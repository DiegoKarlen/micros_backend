import type { RequestHandler, Response } from 'express';
import { AppError } from '../lib/errors';
import type { AuthContext, SessionService } from '../services/session.service';

const notAuthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Ingresá para seguir.');

/**
 * Exige un token de acceso válido (`Authorization: Bearer <token>`) y deja en `res.locals.auth`
 * quién es y en qué empresa trabaja. El chequeo de rol y empresa llega con el módulo de empresas (A-11).
 */
export function requireAuth(sessions: Pick<SessionService, 'authenticate'>): RequestHandler {
  return async (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      next(notAuthenticated());
      return;
    }
    try {
      res.locals.auth = await sessions.authenticate(token);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** El usuario del pedido. Solo en rutas que pasan por requireAuth. */
export function getAuth(res: Response): AuthContext {
  const auth = res.locals.auth as AuthContext | undefined;
  if (!auth) throw new Error('requireAuth must run before getAuth');
  return auth;
}

/**
 * Para los endpoints públicos que, con sesión, dicen algo más (A-15): sin `Authorization` sigue como
 * anónimo; con un token, lo valida igual que requireAuth.
 */
export function optionalAuth(sessions: Pick<SessionService, 'authenticate'>): RequestHandler {
  const required = requireAuth(sessions);
  return (req, res, next) => (req.get('authorization') ? required(req, res, next) : next());
}

/** El usuario del pedido, o null si vino sin sesión (solo después de optionalAuth). */
export const findAuth = (res: Response): AuthContext | null => (res.locals.auth as AuthContext | undefined) ?? null;
