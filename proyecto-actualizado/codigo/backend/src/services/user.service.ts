import type { ChangePasswordRequest, DeleteAccountRequest, MeResponse, UpdateMeRequest } from '@micros/shared';
import type { Realtime } from '../lib/realtime';
import { AppError } from '../lib/errors';
import type { Clock } from '../lib/clock';
import { hashPassword, verifyPassword } from '../lib/password';
import type { CompanyAccessRepository } from '../repositories/company-access.repository';
import type { SessionRepository } from '../repositories/session.repository';
import type { UserRecord, UserRepository } from '../repositories/user.repository';
import type { AuthContext } from './session.service';

export const userMessages = {
  wrongPassword: 'La contraseña no es correcta.',
  currentPasswordRequired: 'Escribí tu contraseña actual.',
  passwordRequired: 'Escribí tu contraseña para confirmar.',
  systemAdmin: 'No se puede borrar la cuenta del administrador del sistema.',
  onlyAdmin:
    'No podés borrar tu cuenta porque sos el único administrador de una empresa. Sumá otro administrador y probá de nuevo.',
  tripInProgress: 'No podés borrar tu cuenta mientras tenés un viaje en curso. Terminalo y probá de nuevo.',
} as const;

export interface UserService {
  /** Mis datos, mis empresas y roles, y la empresa activa (A-02, A-09). */
  getMe(userId: bigint): Promise<MeResponse>;
  /** Cambia nombre, apellido y teléfono (A-09). */
  updateMe(auth: AuthContext, input: UpdateMeRequest): Promise<MeResponse>;
  /** Cambia la contraseña y cierra las otras sesiones (A-09). */
  changePassword(auth: AuthContext, input: ChangePasswordRequest): Promise<void>;
  /** Borrado lógico de la cuenta, con las restricciones de RN-07 (A-10). */
  deleteAccount(auth: AuthContext, input: DeleteAccountRequest): Promise<void>;
}

const invalidSession = () => new AppError(401, 'SESSION_INVALID', 'Tu sesión ya no es válida. Ingresá de nuevo.');

export function createUserService(deps: {
  users: UserRepository;
  companyAccess: CompanyAccessRepository;
  sessions: SessionRepository;
  realtime: Pick<Realtime, 'disconnectUser'>;
  clock: Clock;
}): UserService {
  const { users, companyAccess, sessions, realtime, clock } = deps;

  async function activeUser(userId: bigint): Promise<UserRecord> {
    // La sesión es de un usuario de la base; si borró la cuenta, queda como DELETED y sin email (A-10).
    const user = (await users.findById(userId))!;
    if (user.status !== 'ACTIVE' || !user.email) throw invalidSession();
    return user;
  }

  async function toMe(user: UserRecord): Promise<MeResponse> {
    const companies = await companyAccess.listCompanies(user.id);
    return {
      id: user.id.toString(),
      // activeUser ya revisó que la cuenta tenga email (las borradas no tienen).
      email: user.email!,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      isSystemAdmin: user.isSystemAdmin,
      hasPassword: user.passwordHash !== null,
      activeCompanyId: user.activeCompanyId?.toString() ?? null,
      companies: companies.map((company) => ({ ...company, id: company.id.toString() })),
    };
  }

  /** Si la cuenta tiene contraseña, la que mandó tiene que coincidir. */
  async function checkPassword(user: UserRecord, password: string | undefined, field: string, missing: string) {
    if (user.passwordHash === null) return;
    if (!password) throw new AppError(400, 'VALIDATION_ERROR', missing, { [field]: missing });
    if (!(await verifyPassword(password, user.passwordHash))) {
      throw new AppError(400, 'WRONG_PASSWORD', userMessages.wrongPassword, {
        [field]: userMessages.wrongPassword,
      });
    }
  }

  return {
    getMe: async (userId) => toMe(await activeUser(userId)),

    async updateMe(auth, input) {
      await activeUser(auth.userId);
      // Zod deja solo los campos que vinieron en el body.
      return toMe(await users.updateProfile(auth.userId, input));
    },

    async changePassword(auth, input) {
      const user = await activeUser(auth.userId);
      await checkPassword(user, input.currentPassword, 'currentPassword', userMessages.currentPasswordRequired);
      await users.setPasswordHash(user.id, await hashPassword(input.newPassword));
      await sessions.revokeAll(user.id, clock(), auth.sessionId);
      realtime.disconnectUser(user.id);
    },

    async deleteAccount(auth, input) {
      const user = await activeUser(auth.userId);
      await checkPassword(user, input.password, 'password', userMessages.passwordRequired);
      if (user.isSystemAdmin) throw new AppError(409, 'SYSTEM_ADMIN', userMessages.systemAdmin);
      if ((await companyAccess.companiesWhereOnlyAdmin(user.id)).length > 0) {
        throw new AppError(409, 'ONLY_ADMIN', userMessages.onlyAdmin);
      }
      if (await companyAccess.hasTripInProgress(user.id)) {
        throw new AppError(409, 'TRIP_IN_PROGRESS', userMessages.tripInProgress);
      }
      await users.softDelete(user.id, clock());
      realtime.disconnectUser(user.id);
    },
  };
}
