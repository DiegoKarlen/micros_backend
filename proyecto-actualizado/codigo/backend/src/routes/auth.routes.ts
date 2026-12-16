import { Router, type RequestHandler } from 'express';
import {
  activeCompanyRequestSchema,
  authTokensSchema,
  companySessionResponseSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  refreshRequestSchema,
  registerRequestSchema,
  resetPasswordRequestSchema,
  sessionResponseSchema,
} from '@micros/shared';
import { createAuthController } from '../controllers/auth.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import type { Services } from '../services';

/** /auth (doc 8, módulo 1). El limitador estricto protege registro, login y recuperación. */
export function createAuthRouter(services: Services, strictLimiter: RequestHandler): Router {
  const controller = createAuthController(services.auth, services.sessions, services.companies);
  const authenticated = requireAuth(services.sessions);
  const router = Router();
  router.post('/register', strictLimiter, controller.register);
  router.post('/login', strictLimiter, controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', authenticated, controller.logout);
  router.post('/logout-all', authenticated, controller.logoutAll);
  router.post('/forgot-password', strictLimiter, controller.forgotPassword);
  router.post('/reset-password', strictLimiter, controller.resetPassword);
  router.post('/active-company', authenticated, controller.activeCompany);
  return router;
}

const TAG = 'Autenticación';

export const authDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/auth/register',
    tag: TAG,
    summary: 'Crea una cuenta con email y contraseña y abre la sesión (A-05, RN-74).',
    body: registerRequestSchema,
    responses: {
      201: { description: 'Cuenta creada', schema: sessionResponseSchema },
      409: { description: 'Ya hay una cuenta con ese email (EMAIL_TAKEN)' },
    },
  },
  {
    method: 'post',
    path: '/auth/login',
    tag: TAG,
    summary: 'Entra con email y contraseña. Devuelve los tokens, los datos y las empresas (A-05, A-07).',
    body: loginRequestSchema,
    responses: {
      200: { description: 'Sesión abierta', schema: sessionResponseSchema },
      401: { description: 'Email o contraseña incorrectos (INVALID_CREDENTIALS)' },
      429: { description: 'Bloqueado por intentos (LOGIN_BLOCKED), con Retry-After' },
    },
  },
  {
    method: 'post',
    path: '/auth/refresh',
    tag: TAG,
    summary: 'Renueva la sesión. Si el token ya se había usado, cierra todas las sesiones (A-06).',
    body: refreshRequestSchema,
    responses: {
      200: { description: 'Tokens nuevos', schema: authTokensSchema },
      401: { description: 'SESSION_INVALID, SESSION_EXPIRED o TOKEN_REUSED' },
    },
  },
  {
    method: 'post',
    path: '/auth/logout',
    tag: TAG,
    summary: 'Cierra la sesión actual y borra el token de push del dispositivo (A-12).',
    auth: true,
    responses: { 204: { description: 'Sesión cerrada' } },
  },
  {
    method: 'post',
    path: '/auth/logout-all',
    tag: TAG,
    summary: 'Cierra todas las sesiones salvo la actual (A-14).',
    auth: true,
    responses: { 204: { description: 'Las otras sesiones quedaron cerradas' } },
  },
  {
    method: 'post',
    path: '/auth/forgot-password',
    tag: TAG,
    summary: 'Manda el link de recuperación por mail. Responde igual exista o no el email (A-08).',
    body: forgotPasswordRequestSchema,
    responses: { 204: { description: 'Pedido recibido' } },
  },
  {
    method: 'post',
    path: '/auth/reset-password',
    tag: TAG,
    summary: 'Cambia la contraseña con el link y cierra todas las sesiones (A-08).',
    body: resetPasswordRequestSchema,
    responses: {
      204: { description: 'Contraseña cambiada' },
      400: { description: 'El link se usó o venció (RESET_LINK_INVALID)' },
    },
  },
  {
    method: 'post',
    path: '/auth/active-company',
    tag: TAG,
    summary:
      'Cambia la empresa activa entre las del usuario y devuelve tokens nuevos con ella (A-04). Una empresa ajena o cerrada responde 404 (RN-08).',
    auth: true,
    body: activeCompanyRequestSchema,
    responses: {
      200: { description: 'Tokens con la empresa elegida', schema: companySessionResponseSchema },
      404: { description: 'No tiene un vínculo vigente con esa empresa (NOT_FOUND)' },
    },
  },
];
