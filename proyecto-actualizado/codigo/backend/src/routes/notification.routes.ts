import { Router } from 'express';
import { notificationListSchema, unreadCountSchema } from '@micros/shared';
import { createNotificationController } from '../controllers/notification.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /notifications (doc 8, módulo 14): la bandeja de avisos de cada persona en la empresa activa (F-12). */
export function createNotificationRouter(services: Services): Router {
  const controller = createNotificationController(services.notifications);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('notification.list'), controller.list);
  router.get('/unread-count', can('notification.list'), controller.unreadCount);
  router.post('/read-all', can('notification.markRead'), controller.markAllRead);
  router.post('/:id/read', can('notification.markRead'), controller.markRead);
  return router;
}

const TAG = 'Avisos';

export const notificationDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/notifications',
    tag: TAG,
    summary:
      'Mis avisos en la empresa activa, del más nuevo al más viejo: `limit` (20 por defecto, hasta 50) y `before` (el `nextBefore` de la página anterior) (F-12).',
    auth: true,
    responses: { 200: { description: 'La bandeja', schema: notificationListSchema } },
  },
  {
    method: 'get',
    path: '/notifications/unread-count',
    tag: TAG,
    summary: 'Cuántos avisos no leí. Los retirados por una corrección no cuentan (F-12).',
    auth: true,
    responses: { 200: { description: 'No leídos', schema: unreadCountSchema } },
  },
  {
    method: 'post',
    path: '/notifications/{id}/read',
    tag: TAG,
    summary: 'Marca un aviso mío como leído (F-12).',
    auth: true,
    responses: { 204: { description: 'Leído' }, 404: { description: 'No es un aviso mío en esta empresa' } },
  },
  {
    method: 'post',
    path: '/notifications/read-all',
    tag: TAG,
    summary: 'Marca todos mis avisos de la empresa activa como leídos (F-12).',
    auth: true,
    responses: { 204: { description: 'Leídos' } },
  },
];
