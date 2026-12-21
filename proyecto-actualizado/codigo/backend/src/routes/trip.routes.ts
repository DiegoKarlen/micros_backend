import { Router } from 'express';
import { startTripRequestSchema, todayTripsSchema, tripSchema } from '@micros/shared';
import { createTripController } from '../controllers/trip.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /trips (doc 8, módulo 12): el viaje del conductor. */
export function createTripRouter(services: Services): Router {
  const controller = createTripController(services);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/today', can('trip.today'), controller.today);
  router.post('/', can('trip.start'), controller.start);
  router.get('/:id', can('trip.read'), controller.get);
  return router;
}

const TAG = 'Viajes';

export const tripDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/trips/today',
    tag: TAG,
    summary:
      'Los recorridos de hoy del conductor, por hora de salida, con cuántos van y cuántos no viajan (V-01, V-11).',
    auth: true,
    responses: {
      200: { description: 'Los de hoy; tripId dice si hay que seguir un viaje en curso', schema: todayTripsSchema },
    },
  },
  {
    method: 'post',
    path: '/trips',
    tag: TAG,
    summary: 'Inicia el viaje de hoy: copia las paradas y los pasajeros del día (V-02, V-03, RN-40, RN-41).',
    auth: true,
    body: startTripRequestSchema,
    responses: {
      201: { description: 'El viaje', schema: tripSchema },
      200: { description: 'Ese clientId ya lo había iniciado: el mismo viaje', schema: tripSchema },
      409: {
        description:
          'NOT_TODAY: no sale hoy. ROUTE_NOT_ACTIVE: no está activo. ROUTE_INCOMPLETE: sin vehículo. TRIP_IN_PROGRESS: ya hay uno en curso',
      },
    },
  },
  {
    method: 'get',
    path: '/trips/{id}',
    tag: TAG,
    summary: 'El viaje completo: paradas en orden, pasajeros y su estado (V-04).',
    auth: true,
    responses: {
      200: { description: 'El viaje', schema: tripSchema },
    },
  },
];
