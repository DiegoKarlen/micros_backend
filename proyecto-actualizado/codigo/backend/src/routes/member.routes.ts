import { Router } from 'express';
import { memberDetailSchema, memberListSchema, memberSchema, updateMemberRequestSchema } from '@micros/shared';
import { createMemberController } from '../controllers/member.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /members (doc 8, módulo 5): administradores y conductores de la empresa activa. */
export function createMemberRouter(services: Services): Router {
  const controller = createMemberController(services.members);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('member.list'), controller.list);
  router.post('/drive-myself', can('member.driveMyself'), controller.driveMyself);
  router.get('/:id', can('member.read'), controller.get);
  router.patch('/:id', can('member.update'), controller.update);
  router.delete('/:id', can('member.deactivate'), controller.remove);
  return router;
}

const TAG = 'Miembros';

export const memberDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/members',
    tag: TAG,
    summary: 'Administradores y conductores de la empresa, con filtro por rol y estado y paginado (E-02).',
    auth: true,
    responses: { 200: { description: 'Miembros', schema: memberListSchema } },
  },
  {
    method: 'get',
    path: '/members/{id}',
    tag: TAG,
    summary: 'Un miembro, con sus recorridos asignados (E-02). Uno de otra empresa responde 404 (RN-08).',
    auth: true,
    responses: { 200: { description: 'El miembro', schema: memberDetailSchema } },
  },
  {
    method: 'patch',
    path: '/members/{id}',
    tag: TAG,
    summary:
      'Cambia el rol o lo activa y desactiva (E-02). La empresa nunca queda sin administrador (RN-07); un conductor con un viaje en curso no se da de baja y, al dejar de manejar, sus recorridos quedan sin conductor (RN-09).',
    auth: true,
    body: updateMemberRequestSchema,
    responses: {
      200: { description: 'Miembro actualizado', schema: memberSchema },
      409: { description: 'LAST_ADMIN, ROLE_TAKEN, TRIP_IN_PROGRESS o ACCOUNT_DELETED' },
    },
  },
  {
    method: 'delete',
    path: '/members/{id}',
    tag: TAG,
    summary: 'Baja lógica del vínculo con la empresa, con las mismas reglas (E-02, RN-07, RN-09).',
    auth: true,
    responses: {
      204: { description: 'Vínculo desactivado' },
      409: { description: 'LAST_ADMIN o TRIP_IN_PROGRESS' },
    },
  },
  {
    method: 'post',
    path: '/members/drive-myself',
    tag: TAG,
    summary: 'Yo manejo: suma el rol conductor al administrador que lo pide, con la misma cuenta (E-02, P-01).',
    auth: true,
    responses: { 200: { description: 'El rol conductor del administrador', schema: memberSchema } },
  },
];
