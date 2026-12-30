import type {
  CompanySessionResponse,
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
  SessionResponse,
} from '@micros/shared';
import type { Realtime } from '../lib/realtime';
import { AppError } from '../lib/errors';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { Mailer } from '../lib/mailer';
import { hashPassword, verifyPassword } from '../lib/password';
import { hashToken, randomToken } from '../lib/tokens';
import type { CompanyAccessRepository } from '../repositories/company-access.repository';
import type { CompanyRepository } from '../repositories/company.repository';
import type { LoginAttemptRepository } from '../repositories/login-attempt.repository';
import type { PasswordResetRepository } from '../repositories/password-reset.repository';
import type { Transactions } from '../repositories/transaction';
import type { UserRepository } from '../repositories/user.repository';
import type { UserService } from './user.service';
import { toCompanyDto } from './company.service';
import type { InvitationService } from './invitation.service';
import { noCompanyAccessError } from './permission.service';
import type { AuthContext, SessionService } from './session.service';

/** Bloqueo por intentos (A-07): 5 fallos con el mismo email o 30 desde la misma IP en 15 minutos. */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 30;
/** El link de recuperar contraseña vence en 1 hora (A-08). */
export const RESET_LINK_MS = 60 * 60 * 1000;
/** Como mucho 3 links por cuenta cada 15 minutos, para no llenar la casilla de nadie. */
export const MAX_RESET_LINKS = 3;

export const authMessages = {
  emailTaken: 'Ya hay una cuenta con ese email. Ingresá con tu contraseña o recuperala.',
  invalidCredentials: 'El email o la contraseña no son correctos.',
  loginBlocked: (minutes: number) =>
    `Hiciste muchos intentos seguidos. Por seguridad, esperá ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'} y probá de nuevo.`,
  resetLinkInvalid: 'El link para crear la contraseña ya no sirve: se usó o venció. Pedí uno nuevo.',
} as const;

// Hash de una contraseña que nadie tiene, para tardar lo mismo exista o no el email.
export const DUMMY_HASH =
  'scrypt$00000000000000000000000000000000$' +
  '0000000000000000000000000000000000000000000000000000000000000000' +
  '0000000000000000000000000000000000000000000000000000000000000000';

export interface AuthService {
  register(input: RegisterRequest): Promise<SessionResponse>;
  login(input: LoginRequest, ip: string): Promise<SessionResponse>;
  forgotPassword(input: ForgotPasswordRequest): Promise<void>;
  resetPassword(input: ResetPasswordRequest): Promise<void>;
  /** Elige la empresa activa entre las suyas y da tokens nuevos en la misma sesión (A-04). */
  selectActiveCompany(auth: AuthContext, companyId: bigint): Promise<CompanySessionResponse>;
}

export function createAuthService(deps: {
  users: UserRepository;
  invitations: InvitationService;
  transactions: Transactions;
  companies: CompanyRepository;
  companyAccess: CompanyAccessRepository;
  loginAttempts: LoginAttemptRepository;
  passwordResets: PasswordResetRepository;
  sessions: SessionService;
  userService: UserService;
  mailer: Mailer;
  logger: Logger;
  realtime: Pick<Realtime, 'disconnectUser'>;
  clock: Clock;
  passwordResetUrl: string;
}): AuthService {
  const {
    users,
    invitations,
    transactions,
    companies,
    companyAccess,
    loginAttempts,
    passwordResets,
    sessions,
    userService,
    mailer,
    logger,
    realtime,
    clock,
  } = deps;

  /**
   * Si hay bloqueo, cuántos milisegundos faltan para que se levante: 15 minutos desde el fallo
   * que llegó al tope. Los pedidos bloqueados no cuentan como fallos nuevos.
   */
  async function lockout(email: string, ip: string, now: Date): Promise<number> {
    const since = new Date(now.getTime() - LOGIN_WINDOW_MS);
    const [byEmail, byIp] = await Promise.all([
      loginAttempts.failuresByEmail(email, since, MAX_FAILURES_PER_EMAIL),
      loginAttempts.failuresByIp(ip, since, MAX_FAILURES_PER_IP),
    ]);
    const until = (failures: Date[], max: number) =>
      failures.length >= max ? failures[0]!.getTime() + LOGIN_WINDOW_MS - now.getTime() : 0;
    return Math.max(until(byEmail, MAX_FAILURES_PER_EMAIL), until(byIp, MAX_FAILURES_PER_IP));
  }

  async function openSession(user: Parameters<SessionService['start']>[0]): Promise<SessionResponse> {
    const tokens = await sessions.start(user);
    return { tokens, me: await userService.getMe(user.id) };
  }

  return {
    async register(input) {
      const { invitationToken } = input;
      // Con invitación, primero se revisa que el link sirva: así no queda una cuenta sin vínculo.
      if (invitationToken) await invitations.assertUsable(invitationToken);
      const data = {
        email: input.email,
        passwordHash: await hashPassword(input.password),
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
      };
      const emailTaken = () =>
        new AppError(409, 'EMAIL_TAKEN', authMessages.emailTaken, { email: authMessages.emailTaken });

      if (!invitationToken) {
        const user = await users.create(data);
        if (!user) throw emailTaken();
        return openSession(user);
      }
      // La cuenta y el vínculo se crean juntos: si la invitación falla, no queda la cuenta (F-01, A-01).
      const created = await transactions.run(async (tx) => {
        const user = await users.create(data, tx);
        if (!user) throw emailTaken();
        await invitations.redeem(user.id, invitationToken, tx);
        return user;
      });
      // Ya con la empresa de la invitación como activa (A-04).
      return openSession((await users.findById(created.id))!);
    },

    async login(input, ip) {
      const now = clock();
      const waitMs = await lockout(input.email, ip, now);
      if (waitMs > 0) {
        const minutes = Math.ceil(waitMs / 60_000);
        throw new AppError(429, 'LOGIN_BLOCKED', authMessages.loginBlocked(minutes), undefined, {
          'Retry-After': String(Math.ceil(waitMs / 1000)),
        });
      }

      const user = await users.findByEmail(input.email);
      const passwordOk = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
      const succeeded = Boolean(user?.passwordHash) && passwordOk;
      await loginAttempts.record({ email: input.email, ip, succeeded }, now);
      // El mismo mensaje si el email no existe o si la contraseña está mal.
      if (!user || !succeeded) throw new AppError(401, 'INVALID_CREDENTIALS', authMessages.invalidCredentials);
      return openSession(user);
    },

    async forgotPassword(input) {
      const now = clock();
      const user = await users.findByEmail(input.email);
      // Siempre se responde igual, exista o no la cuenta (A-08).
      if (!user?.email) return;
      if ((await passwordResets.countSince(user.id, new Date(now.getTime() - LOGIN_WINDOW_MS))) >= MAX_RESET_LINKS) {
        return;
      }
      const token = randomToken();
      await passwordResets.create(
        { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + RESET_LINK_MS) },
        now,
      );
      const link = `${deps.passwordResetUrl}?token=${encodeURIComponent(token)}`;
      try {
        await mailer.send({
          to: user.email,
          subject: 'Crear una contraseña nueva en MICROS',
          text: [
            `Hola, ${user.firstName}:`,
            '',
            'Pediste crear una contraseña nueva. Entrá a este link y elegila:',
            link,
            '',
            'El link sirve una sola vez y vence en 1 hora.',
            'Si no lo pediste vos, ignorá este mail: tu contraseña sigue igual.',
          ].join('\n'),
        });
      } catch (error) {
        logger.error({ err: error }, 'password reset mail failed');
      }
    },

    async resetPassword(input) {
      const now = clock();
      const record = await passwordResets.findByTokenHash(hashToken(input.token));
      const invalid = () => new AppError(400, 'RESET_LINK_INVALID', authMessages.resetLinkInvalid);
      if (!record || record.expiresAt <= now) throw invalid();
      // Una cuenta borrada queda en la base como DELETED (A-10): el usuario del link existe.
      const user = (await users.findById(record.userId))!;
      if (user.status !== 'ACTIVE') throw invalid();
      // Usado o no se decide al consumirlo, de forma atómica. Al restablecer se cierran todas las sesiones (A-08).
      if (!(await passwordResets.consume(record, await hashPassword(input.password), now))) throw invalid();
      realtime.disconnectUser(user.id);
    },

    async selectActiveCompany(auth, companyId) {
      // Solo entre las suyas, vigentes. Una ajena o cerrada responde 404, nunca 403 (RN-08).
      if (!(await companyAccess.accessibleCompanyIds(auth.userId)).includes(companyId)) {
        const access = await companyAccess.accessIn(auth.userId, companyId);
        throw noCompanyAccessError((access?.roles.length ?? 0) > 0);
      }
      // Está entre las suyas vigentes: la empresa existe.
      const company = (await companies.findById(companyId))!;
      // La app recuerda la última elegida (A-04).
      await users.setActiveCompany(auth.userId, companyId);
      const tokens = await sessions.switchCompany(auth, companyId);
      return { tokens, me: await userService.getMe(auth.userId), company: toCompanyDto(company) };
    },
  };
}
