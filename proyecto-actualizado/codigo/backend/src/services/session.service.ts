import { randomUUID } from 'node:crypto';
import type { Realtime } from '../lib/realtime';
import type { AuthTokens } from '@micros/shared';
import { AppError } from '../lib/errors';
import type { Clock } from '../lib/clock';
import { ACCESS_TOKEN_SECONDS, AccessTokenError, hashToken, randomToken, type AccessTokens } from '../lib/tokens';
import type { SessionRepository } from '../repositories/session.repository';
import type { UserRecord, UserRepository } from '../repositories/user.repository';

export const REFRESH_TOKEN_DAYS = 30;
/** Dos pestañas o dos pedidos que renuevan a la vez usan el mismo token: dentro de esta ventana no es robo (A-06). */
export const REUSE_GRACE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Quién hace el pedido, según su token de acceso. */
export interface AuthContext {
  userId: bigint;
  sessionId: string;
  activeCompanyId: bigint | null;
}

export const sessionMessages = {
  invalid: 'Tu sesión ya no es válida. Ingresá de nuevo.',
  expired: 'Tu sesión venció. Ingresá de nuevo.',
  reused: 'Por seguridad cerramos todas tus sesiones. Ingresá de nuevo.',
  accessExpired: 'Tu sesión expiró. Renovala para seguir.',
} as const;

const invalidSession = () => new AppError(401, 'SESSION_INVALID', sessionMessages.invalid);

export interface SessionService {
  /** Abre una sesión nueva (login o registro), con la empresa activa que le corresponde (A-04). */
  start(user: UserRecord): Promise<AuthTokens>;
  /** Renueva la sesión: rota el token de renovación y da uno de acceso nuevo (A-06). */
  refresh(refreshToken: string): Promise<AuthTokens>;
  /** Valida un token de acceso: firma, vencimiento, sesión abierta y cuenta activa. */
  authenticate(accessToken: string): Promise<AuthContext>;
  /** Cierra la sesión actual (A-12). */
  logout(auth: AuthContext): Promise<void>;
  /** Cierra todas las sesiones salvo la actual (A-14). */
  logoutOthers(auth: AuthContext): Promise<void>;
  /** Tokens nuevos para la misma sesión, con otra empresa activa (A-04, P-12). Los anteriores quedan cerrados. */
  switchCompany(auth: AuthContext, companyId: bigint): Promise<AuthTokens>;
}

export function createSessionService(deps: {
  sessions: SessionRepository;
  users: UserRepository;
  accessTokens: AccessTokens;
  realtime: Pick<Realtime, 'disconnectUser'>;
  clock: Clock;
  /** La empresa activa que le toca al abrir o renovar la sesión (A-04). */
  activeCompany: (user: UserRecord) => Promise<bigint | null>;
}): SessionService {
  const { sessions, users, accessTokens, realtime, clock, activeCompany } = deps;

  async function issue(userId: bigint, activeCompanyId: bigint | null, tokenFamily: string, now: Date) {
    const refreshToken = randomToken();
    await sessions.create(
      {
        userId,
        tokenFamily,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_DAYS * DAY_MS),
      },
      now,
    );
    const accessToken = await accessTokens.sign({ userId, sessionId: tokenFamily, activeCompanyId }, now);
    return { accessToken, refreshToken, accessTokenExpiresIn: ACCESS_TOKEN_SECONDS };
  }

  return {
    start: async (user) => issue(user.id, await activeCompany(user), randomUUID(), clock()),

    async refresh(refreshToken) {
      const now = clock();
      const stored = await sessions.findByTokenHash(hashToken(refreshToken));
      if (!stored) throw invalidSession();

      if (stored.revokedAt) {
        // Cerrada por logout (no por una renovación): ya no sirve.
        if (!(await sessions.wasRotated(stored))) throw invalidSession();
        if (now.getTime() - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
          // Un token ya renovado que vuelve a aparecer: puede ser robado (A-06).
          await sessions.revokeAll(stored.userId, now);
          realtime.disconnectUser(stored.userId);
          throw new AppError(401, 'TOKEN_REUSED', sessionMessages.reused);
        }
        // Renovación simultánea dentro de la ventana: sigue, si la sesión no se cerró después.
        if (!(await sessions.isActive(stored.userId, stored.tokenFamily, now))) throw invalidSession();
      }

      if (stored.expiresAt <= now) throw new AppError(401, 'SESSION_EXPIRED', sessionMessages.expired);

      // La sesión es de un usuario de la base; si borró la cuenta, queda como DELETED (A-10).
      const user = (await users.findById(stored.userId))!;
      if (user.status !== 'ACTIVE') throw invalidSession();

      // Cierra esta fila; si ya estaba cerrada (renovación simultánea), no cambia nada.
      await sessions.closeRotated(stored.id, now);
      return issue(user.id, await activeCompany(user), stored.tokenFamily, now);
    },

    async authenticate(accessToken) {
      const now = clock();
      let claims;
      try {
        claims = await accessTokens.verify(accessToken, now);
      } catch (error) {
        if (error instanceof AccessTokenError && error.reason === 'expired') {
          // El único 401 que el cliente resuelve renovando con /auth/refresh.
          throw new AppError(401, 'TOKEN_EXPIRED', sessionMessages.accessExpired);
        }
        throw invalidSession();
      }
      if (!(await sessions.isActive(claims.userId, claims.sessionId, now))) throw invalidSession();
      // La sesión está abierta: es de un usuario de la base. Si borró la cuenta, queda como DELETED (A-10).
      const user = (await users.findById(claims.userId))!;
      if (user.status !== 'ACTIVE') throw invalidSession();
      return claims;
    },

    // Con la sesión cerrada se cortan sus sockets; las otras sesiones se vuelven a conectar solas.
    async logout(auth) {
      await sessions.revokeFamily(auth.userId, auth.sessionId, clock());
      realtime.disconnectUser(auth.userId);
    },

    async logoutOthers(auth) {
      await sessions.revokeAll(auth.userId, clock(), auth.sessionId);
      realtime.disconnectUser(auth.userId);
    },

    async switchCompany(auth, companyId) {
      const now = clock();
      await sessions.closeOpen(auth.userId, auth.sessionId, now);
      return issue(auth.userId, companyId, auth.sessionId, now);
    },
  };
}
