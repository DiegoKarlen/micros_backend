import { Router } from 'express';
import {
  messageDetailSchema,
  messageListQuerySchema,
  messageListSchema,
  messageSchema,
  replyMessageRequestSchema,
  sendMessageRequestSchema,
} from '@micros/shared';
import { createMessageController } from '../controllers/message.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /messages (doc 8, módulo 15): los mensajes entre la empresa, el conductor y las familias (N-10 a N-20). */
export function createMessageRouter(services: Services): Router {
  const controller = createMessageController(services.messages);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('message.list'), controller.list);
  router.post('/', can('message.send'), controller.send);
  router.get('/:id', can('message.read'), controller.get);
  router.post('/:id/reply', can('message.reply'), controller.reply);
  router.post('/:id/read', can('message.markRead'), controller.markRead);
  return router;
}

const TAG = 'Mensajes';

export const messageDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/messages',
    tag: TAG,
    summary: `Mis mensajes, mandados y recibidos, del más nuevo al más viejo (N-10). Con \`before\` y \`limit\` (${messageListQuerySchema.shape.limit.def.defaultValue} por defecto).`,
    auth: true,
    responses: { 200: { description: 'Mensajes', schema: messageListSchema } },
  },
  {
    method: 'post',
    path: '/messages',
    tag: TAG,
    summary:
      'Manda un mensaje: la empresa, a todas las familias, a las de un recorrido o un destino, o a los responsables de un pasajero; el conductor, a las de sus recorridos; un responsable, a la empresa sobre su hijo (RN-55). Llega como aviso.',
    auth: true,
    body: sendMessageRequestSchema,
    responses: {
      201: { description: 'Mandado', schema: messageSchema },
      200: { description: 'Ese clientId ya lo había mandado: el mismo mensaje (V-19, V-13)', schema: messageSchema },
    },
  },
  {
    method: 'get',
    path: '/messages/{id}',
    tag: TAG,
    summary:
      'Un mensaje con sus respuestas (quien lo recibió ve solo las suyas) y, para quien lo mandó, quiénes lo leyeron (N-13, N-19).',
    auth: true,
    responses: { 200: { description: 'El mensaje', schema: messageDetailSchema } },
  },
  {
    method: 'post',
    path: '/messages/{id}/reply',
    tag: TAG,
    summary: 'Contesta un mensaje recibido. La respuesta le llega solo a quien lo escribió (N-13, RN-54).',
    auth: true,
    body: replyMessageRequestSchema,
    responses: { 201: { description: 'Contestado', schema: messageSchema } },
  },
  {
    method: 'post',
    path: '/messages/{id}/read',
    tag: TAG,
    summary: 'Marca como leído un mensaje recibido (N-19).',
    auth: true,
    responses: { 204: { description: 'Leído' } },
  },
];
