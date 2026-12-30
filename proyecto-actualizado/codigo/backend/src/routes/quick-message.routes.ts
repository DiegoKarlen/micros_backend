import { Router } from 'express';
import {
  createQuickMessageRequestSchema,
  quickMessageListSchema,
  quickMessageSchema,
  updateQuickMessageRequestSchema,
} from '@micros/shared';
import { createQuickMessageController } from '../controllers/quick-message.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /quick-messages (doc 8, módulo 15): las frases listas para el viaje (N-12, V-19). */
export function createQuickMessageRouter(services: Services): Router {
  const controller = createQuickMessageController(services.quickMessages);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('quickMessage.list'), controller.list);
  router.post('/', can('quickMessage.create'), controller.create);
  router.patch('/:id', can('quickMessage.update'), controller.update);
  router.delete('/:id', can('quickMessage.deactivate'), controller.deactivate);
  return router;
}

const TAG = 'Mensajes';

export const quickMessageDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/quick-messages',
    tag: TAG,
    summary: 'Las frases generales y las de la empresa, para mandar desde el viaje con un toque (N-12, V-19).',
    auth: true,
    responses: { 200: { description: 'Frases', schema: quickMessageListSchema } },
  },
  {
    method: 'post',
    path: '/quick-messages',
    tag: TAG,
    summary: 'Agrega una frase de la empresa, al final de la lista (N-12).',
    auth: true,
    body: createQuickMessageRequestSchema,
    responses: { 201: { description: 'Agregada', schema: quickMessageSchema } },
  },
  {
    method: 'patch',
    path: '/quick-messages/{id}',
    tag: TAG,
    summary: 'Cambia el texto o el lugar en la lista de una frase de la empresa. Las generales no se cambian (N-12).',
    auth: true,
    body: updateQuickMessageRequestSchema,
    responses: { 200: { description: 'Cambiada', schema: quickMessageSchema } },
  },
  {
    method: 'delete',
    path: '/quick-messages/{id}',
    tag: TAG,
    summary: 'Desactiva una frase de la empresa: deja de aparecer, pero no se borra (N-12, RN-71).',
    auth: true,
    responses: { 204: { description: 'Desactivada' } },
  },
];
