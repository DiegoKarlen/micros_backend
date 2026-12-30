import { Router } from 'express';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  notificationPreferencesSchema,
  registerDeviceRequestSchema,
  updateNotificationPreferencesRequestSchema,
  updateMeRequestSchema,
} from '@micros/shared';
import { createAccountController } from '../controllers/account.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import type { Services } from '../services';

/** /me (doc 8, módulo 2). Todas sus rutas necesitan sesión. */
export function createAccountRouter(services: Services): Router {
  const controller = createAccountController(services.users, services.devices, services.notificationPreferences);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', controller.get);
  router.patch('/', controller.update);
  router.put('/password', controller.changePassword);
  router.delete('/', controller.remove);
  router.post('/devices', controller.registerDevice);
  router.delete('/devices/:token', controller.removeDevice);
  router.get('/notification-preferences', controller.preferences);
  router.put('/notification-preferences', controller.updatePreferences);
  return router;
}

const TAG = 'Mi cuenta';

export const accountDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/me',
    tag: TAG,
    summary: 'Mis datos, mis empresas y roles, y la empresa activa (A-02, A-09).',
    auth: true,
    responses: { 200: { description: 'Mis datos', schema: meResponseSchema } },
  },
  {
    method: 'patch',
    path: '/me',
    tag: TAG,
    summary: 'Cambia nombre, apellido y teléfono (A-09).',
    auth: true,
    body: updateMeRequestSchema,
    responses: { 200: { description: 'Datos actualizados', schema: meResponseSchema } },
  },
  {
    method: 'put',
    path: '/me/password',
    tag: TAG,
    summary: 'Cambia la contraseña y cierra las otras sesiones (A-09).',
    auth: true,
    body: changePasswordRequestSchema,
    responses: {
      204: { description: 'Contraseña cambiada' },
      400: { description: 'La contraseña actual no es correcta (WRONG_PASSWORD)' },
    },
  },
  {
    method: 'delete',
    path: '/me',
    tag: TAG,
    summary: 'Borrado lógico de la cuenta; el email queda libre (A-10, RN-07).',
    auth: true,
    body: deleteAccountRequestSchema,
    responses: {
      204: { description: 'Cuenta borrada' },
      409: { description: 'No se puede borrar: SYSTEM_ADMIN, ONLY_ADMIN o TRIP_IN_PROGRESS' },
    },
  },
  {
    method: 'post',
    path: '/me/devices',
    tag: TAG,
    summary:
      'Registra el token de push de este celular para esta sesión (A-12). Si lo tenía otra cuenta, pasa a esta; cerrar la sesión lo borra.',
    auth: true,
    body: registerDeviceRequestSchema,
    responses: { 204: { description: 'Registrado' } },
  },
  {
    method: 'delete',
    path: '/me/devices/{token}',
    tag: TAG,
    summary: 'Quita un token de push mío (A-12). Si no existe, no hace nada.',
    auth: true,
    responses: { 204: { description: 'Quitado' } },
  },
  {
    method: 'get',
    path: '/me/notification-preferences',
    tag: TAG,
    summary: 'Cada tipo de aviso, prendido o apagado, y los minutos de «llegando» (F-13, RN-51).',
    auth: true,
    responses: { 200: { description: 'Mis preferencias', schema: notificationPreferencesSchema } },
  },
  {
    method: 'put',
    path: '/me/notification-preferences',
    tag: TAG,
    summary: 'Cambia solo lo que viene: los minutos de «llegando» (1 a 30) y los tipos que se prenden o apagan (F-13).',
    auth: true,
    body: updateNotificationPreferencesRequestSchema,
    responses: { 200: { description: 'Mis preferencias', schema: notificationPreferencesSchema } },
  },
];
