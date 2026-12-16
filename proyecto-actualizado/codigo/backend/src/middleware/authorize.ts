import type { RequestHandler, Response } from 'express';
import type { Action } from '../lib/permissions';
import type { Access, PermissionService } from '../services/permission.service';
import { getAuth } from './auth';

/**
 * Middleware de permisos (A-11). Va después de requireAuth: resuelve los roles de la persona en la
 * empresa activa del token, aplica la matriz de `lib/permissions.ts` para esa acción y deja el
 * resultado en `res.locals.access`. La ruta dice el recurso; la acción, quién puede (doc 8, regla 2).
 */
export function authorize(permissions: Pick<PermissionService, 'authorize'>, action: Action): RequestHandler {
  return async (_req, res, next) => {
    try {
      res.locals.access = await permissions.authorize(getAuth(res), action);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Lo que puede hacer quien pide. Solo en rutas que pasan por authorize. */
export function getAccess(res: Response): Access {
  const access = res.locals.access as Access | undefined;
  if (!access) throw new Error('authorize must run before getAccess');
  return access;
}
