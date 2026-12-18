import { Router } from 'express';
import { placeListSchema } from '@micros/shared';
import { createPlaceController } from '../controllers/place.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /places (doc 8, módulo 20): lugares para elegir en el mapa un destino o un domicilio (D-17). */
export function createPlaceRouter(services: Services): Router {
  const controller = createPlaceController(services.places);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', authorize(services.permissions, 'place.search'), controller.search);
  return router;
}

export const placeDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/places',
    tag: 'Lugares',
    summary:
      'Lugares por nombre o dirección para elegir en el mapa un destino o un domicilio, en el país de la empresa y, con lat y lng, cerca de ese punto. No hay catálogo: salen del proveedor de mapas (R-14, F-16, D-17). Hasta 6, sin repetir lugares a menos de 100 m.',
    auth: true,
    responses: { 200: { description: 'Lugares', schema: placeListSchema } },
  },
];
