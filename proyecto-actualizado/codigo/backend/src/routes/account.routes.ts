import { Router } from 'express';
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  meResponseSchema,
  updateMeRequestSchema,
} from '@micros/shared';
import { createAccountController } from '../controllers/account.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import type { Services } from '../services';

/** /me (doc 8, módulo 2). Todas sus rutas necesitan sesión. */
export function createAccountRouter(services: Services): Router {
  const controller = createAccountController(services.accounts);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', controller.get);
  router.patch('/', controller.update);
  router.put('/password', controller.changePassword);
  router.delete('/', controller.remove);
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
];
