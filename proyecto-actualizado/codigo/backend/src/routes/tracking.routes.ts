import { Router } from 'express';
import { trackingSchema } from '@micros/shared';
import { createTrackingController } from '../controllers/tracking.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /tracking (doc 8, módulo 13): la vista de la familia de un viaje (RN-26). */
export function createTrackingRouter(services: Services): Router {
  const controller = createTrackingController(services.tracking);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/passengers/:id', authorize(services.permissions, 'tracking.read'), controller.passenger);
  return router;
}

export const trackingDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/tracking/passengers/{id}',
    tag: 'Seguimiento',
    summary:
      'Lo que ve la familia de su hijo hoy: frase, ventana de seguimiento, posición del micro, línea de tiempo con las paradas ajenas agrupadas, conductor y vehículo (F-04 a F-10, RN-26, RN-50).',
    auth: true,
    responses: {
      200: { description: 'El día del pasajero', schema: trackingSchema },
      404: { description: 'No es un pasajero suyo' },
    },
  },
];
