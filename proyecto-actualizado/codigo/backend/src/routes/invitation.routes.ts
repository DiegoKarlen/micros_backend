import { Router, type RequestHandler } from 'express';
import {
  acceptInvitationRequestSchema,
  companySessionResponseSchema,
  createInvitationRequestSchema,
  invitationLinkResponseSchema,
  invitationListSchema,
  invitationPreviewSchema,
} from '@micros/shared';
import { createInvitationController } from '../controllers/invitation.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /invitations (doc 8, módulo 6). Ver por token es público y lleva el limitador estricto. */
export function createInvitationRouter(services: Services, strictLimiter: RequestHandler): Router {
  const controller = createInvitationController(services.invitations);
  const authenticated = requireAuth(services.sessions);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.get('/by-token/:token', strictLimiter, controller.preview);
  router.post('/accept', strictLimiter, authenticated, controller.accept);
  router.post('/', authenticated, can('invitation.create'), controller.create);
  router.get('/', authenticated, can('invitation.list'), controller.list);
  router.post('/:id/resend', authenticated, can('invitation.resend'), controller.resend);
  router.delete('/:id', authenticated, can('invitation.cancel'), controller.cancel);
  return router;
}

const TAG = 'Invitaciones';

export const invitationDocs: RouteDoc[] = [
  {
    method: 'post',
    path: '/invitations',
    tag: TAG,
    summary:
      'Invita a alguien con un rol y, para la familia, un pasajero. Devuelve el link y el texto para WhatsApp, solo a quien invita. El administrador invita a cualquier rol; el responsable, solo a otro responsable o a un autorizado de su hijo (A-01, E-06, F-15, RN-03). Sirve una vez y vence según el parámetro invitation_valid_days (RN-02).',
    auth: true,
    body: createInvitationRequestSchema,
    responses: {
      201: { description: 'La invitación con su link', schema: invitationLinkResponseSchema },
      403: { description: 'No puede invitar a ese rol (FORBIDDEN)' },
      404: { description: 'El pasajero no es de la empresa, o no es su hijo' },
      409: { description: 'El pasajero está dado de baja (PASSENGER_INACTIVE)' },
    },
  },
  {
    method: 'get',
    path: '/invitations',
    tag: TAG,
    summary: 'Invitaciones de la empresa: pendientes, aceptadas, vencidas o canceladas, con paginado (E-08).',
    auth: true,
    responses: { 200: { description: 'Invitaciones', schema: invitationListSchema } },
  },
  {
    method: 'post',
    path: '/invitations/{id}/resend',
    tag: TAG,
    summary:
      'Un link nuevo para una invitación pendiente o vencida; el anterior deja de servir (E-08, E-12). El responsable, solo las suyas.',
    auth: true,
    responses: {
      200: { description: 'La invitación con el link nuevo', schema: invitationLinkResponseSchema },
      409: { description: 'Ya se aceptó o se canceló (INVITATION_NOT_RENEWABLE)' },
    },
  },
  {
    method: 'delete',
    path: '/invitations/{id}',
    tag: TAG,
    summary: 'Cancela una invitación pendiente (E-08).',
    auth: true,
    responses: {
      204: { description: 'Cancelada' },
      409: { description: 'No está pendiente (INVITATION_NOT_PENDING)' },
    },
  },
  {
    method: 'get',
    path: '/invitations/by-token/{token}',
    tag: TAG,
    summary:
      'Público: empresa, rol y pasajero, para mostrar antes de aceptar (A-16, F-01). Una usada, vencida o cancelada también responde, con su estado.',
    auth: false,
    responses: {
      200: { description: 'La invitación', schema: invitationPreviewSchema },
      404: { description: 'El link no existe (INVITATION_NOT_FOUND)' },
    },
  },
  {
    method: 'post',
    path: '/invitations/accept',
    tag: TAG,
    summary:
      'Acepta la invitación con la cuenta de la sesión: suma el vínculo (o lo reactiva), deja esa empresa como activa y devuelve tokens nuevos (F-01, A-01). Sin cuenta, se usa POST /auth/register con invitationToken.',
    auth: true,
    body: acceptInvitationRequestSchema,
    responses: {
      200: { description: 'Tokens con la empresa de la invitación', schema: companySessionResponseSchema },
      404: {
        description: 'El link no existe (INVITATION_NOT_FOUND) o la empresa no está disponible (COMPANY_UNAVAILABLE)',
      },
      409: { description: 'INVITATION_USED, INVITATION_EXPIRED o INVITATION_CANCELED' },
    },
  },
];
