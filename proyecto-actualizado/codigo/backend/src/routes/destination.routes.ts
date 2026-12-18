import { Router } from 'express';
import {
  createDestinationRequestSchema,
  destinationListSchema,
  destinationSchema,
  placeListSchema,
  updateDestinationRequestSchema,
} from '@micros/shared';
import { createDestinationController } from '../controllers/destination.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /destinations (doc 8, módulo 8): escuelas y clubes de la empresa activa, elegidos en el mapa (R-14). */
export function createDestinationRouter(services: Services): Router {
  const controller = createDestinationController(services.destinations);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('destination.list'), controller.list);
  router.get('/places', can('destination.searchPlaces'), controller.searchPlaces);
  router.post('/', can('destination.create'), controller.create);
  router.patch('/:id', can('destination.update'), controller.update);
  router.post('/:id/deactivate', can('destination.deactivate'), controller.deactivate);
  router.post('/:id/activate', can('destination.activate'), controller.activate);
  return router;
}

const TAG = 'Destinos';

export const destinationDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/destinations',
    tag: TAG,
    summary: 'Los destinos de la empresa, por nombre (search), con filtro de activos y paginado (R-14).',
    auth: true,
    responses: { 200: { description: 'Destinos', schema: destinationListSchema } },
  },
  {
    method: 'get',
    path: '/destinations/places',
    tag: TAG,
    summary:
      'Lugares por nombre o dirección para elegir en el mapa, en el país de la empresa y, con lat y lng, cerca de ese punto. No hay catálogo: salen del proveedor de mapas (R-14, D-17). Hasta 6, sin repetir lugares a menos de 100 m.',
    auth: true,
    responses: { 200: { description: 'Lugares', schema: placeListSchema } },
  },
  {
    method: 'post',
    path: '/destinations',
    tag: TAG,
    summary: 'Crea un destino con el lugar elegido en el mapa: nombre, dirección y punto (R-14).',
    auth: true,
    body: createDestinationRequestSchema,
    responses: { 201: { description: 'Destino creado', schema: destinationSchema } },
  },
  {
    method: 'patch',
    path: '/destinations/{id}',
    tag: TAG,
    summary: 'Cambia el nombre o la ubicación (dirección y punto juntos) (R-14). Uno de otra empresa responde 404.',
    auth: true,
    body: updateDestinationRequestSchema,
    responses: { 200: { description: 'Destino actualizado', schema: destinationSchema } },
  },
  {
    method: 'post',
    path: '/destinations/{id}/deactivate',
    tag: TAG,
    summary: 'Lo desactiva: un destino nunca se borra (RN-33).',
    auth: true,
    responses: { 200: { description: 'Destino desactivado', schema: destinationSchema } },
  },
  {
    method: 'post',
    path: '/destinations/{id}/activate',
    tag: TAG,
    summary: 'Lo vuelve a activar (R-14).',
    auth: true,
    responses: { 200: { description: 'Destino activo', schema: destinationSchema } },
  },
];
