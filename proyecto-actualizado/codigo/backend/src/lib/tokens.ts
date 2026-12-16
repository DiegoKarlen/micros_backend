import { createHash, randomBytes } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';

/** Token aleatorio para un link o una renovación: 32 bytes en base64url. */
export const randomToken = (): string => randomBytes(32).toString('base64url');

/** En la base se guarda solo el sha256 del token, nunca el token (A-06, A-08). */
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const ACCESS_TOKEN_SECONDS = 15 * 60;

/**
 * Contenido del token de acceso.
 * - `sub`: el usuario.
 * - `sid`: la sesión (token_family): si se cierra, el token deja de valer aunque no haya vencido.
 * - `cid`: la empresa activa (A-04), o null si todavía no tiene.
 */
export interface AccessTokenClaims {
  userId: bigint;
  sessionId: string;
  activeCompanyId: bigint | null;
}

export class AccessTokenError extends Error {
  constructor(readonly reason: 'expired' | 'invalid') {
    super(`Access token ${reason}`);
    this.name = 'AccessTokenError';
  }
}

const ISSUER = 'micros-api';

export function createAccessTokens(secret: string) {
  const key = new TextEncoder().encode(secret);

  return {
    async sign(claims: AccessTokenClaims, now = new Date()): Promise<string> {
      const issuedAt = Math.floor(now.getTime() / 1000);
      return new SignJWT({ sid: claims.sessionId, cid: claims.activeCompanyId?.toString() ?? null })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.userId.toString())
        .setIssuer(ISSUER)
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + ACCESS_TOKEN_SECONDS)
        .sign(key);
    },

    async verify(token: string, now = new Date()): Promise<AccessTokenClaims> {
      let payload;
      try {
        ({ payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          issuer: ISSUER,
          currentDate: now,
        }));
      } catch (error) {
        throw new AccessTokenError(error instanceof errors.JWTExpired ? 'expired' : 'invalid');
      }
      const { sid, cid } = payload;
      // String(undefined) no son dígitos: un token sin sub tampoco pasa.
      const sub = String(payload.sub);
      if (!/^\d+$/.test(sub) || typeof sid !== 'string') {
        throw new AccessTokenError('invalid');
      }
      if (cid !== null && (typeof cid !== 'string' || !/^\d+$/.test(cid))) throw new AccessTokenError('invalid');
      return { userId: BigInt(sub), sessionId: sid, activeCompanyId: cid === null ? null : BigInt(cid) };
    },
  };
}

export type AccessTokens = ReturnType<typeof createAccessTokens>;
