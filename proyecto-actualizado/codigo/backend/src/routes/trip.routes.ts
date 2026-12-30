import { Router } from 'express';
import {
  cancelTripRequestSchema,
  fleetSchema,
  startTripRequestSchema,
  todayTripsSchema,
  tripListSchema,
  tripLocationsRequestSchema,
  tripLocationsResultSchema,
  tripMarksRequestSchema,
  tripMarksResultSchema,
  tripPathSchema,
  tripPendingSchema,
  tripSchema,
  tripStopActionRequestSchema,
} from '@micros/shared';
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
  router.get('/in-progress', can('trip.fleet'), controller.fleet);
  router.get('/export', can('trip.export'), controller.export);
  router.get('/', can('trip.list'), controller.list);
  router.post('/', can('trip.start'), controller.start);
  router.get('/:id', can('trip.read'), controller.get);
  router.post('/:id/marks', can('trip.mark'), controller.mark);
  router.post('/:id/stops/:tripStopId/arrive', can('trip.arrive'), controller.arrive);
  router.post('/:id/stops/:tripStopId/depart', can('trip.depart'), controller.depart);
  router.get('/:id/pending', can('trip.pending'), controller.pending);
  router.post('/:id/finish', can('trip.finish'), controller.finish);
  router.post('/:id/cancel', can('trip.cancel'), controller.cancel);
  router.post('/:id/locations', can('trip.locate'), controller.locate);
  router.get('/:id/locations', can('trip.path'), controller.path);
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
    method: 'get',
    path: '/trips/export',
    tag: TAG,
    summary:
      'El historial filtrado, todo, en Excel (.xlsx): una fila por viaje, horas en la zona de la empresa (H-07).',
    auth: true,
    responses: {
      200: { description: 'El archivo .xlsx, para bajar (Content-Disposition: attachment)' },
      400: { description: 'VALIDATION_ERROR: un filtro inválido' },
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
  {
    method: 'post',
    path: '/trips/{id}/marks',
    tag: TAG,
    summary:
      'Un lote de marcas (Subió, No está, Bajó), también de la cola sin señal. Una marca repetida se guarda una vez (V-05, V-06, V-07, V-13, RN-47).',
    auth: true,
    body: tripMarksRequestSchema,
    responses: {
      200: {
        description: 'El viaje como quedó, y las marcas que no se aplicaron con su motivo',
        schema: tripMarksResultSchema,
      },
      409: { description: 'TRIP_CLOSED: el viaje ya terminó o se canceló' },
    },
  },
  {
    method: 'post',
    path: '/trips/{id}/stops/{tripStopId}/arrive',
    tag: TAG,
    summary: '«Llegué a [destino]», en la ida: bajan todos los que subieron con ese destino (V-08, RN-43).',
    auth: true,
    body: tripStopActionRequestSchema,
    responses: {
      200: { description: 'El viaje', schema: tripSchema },
      409: {
        description:
          'NOT_A_DESTINATION, WRONG_DIRECTION (es de la vuelta) o TRIP_CLOSED: el viaje ya terminó o se canceló',
      },
    },
  },
  {
    method: 'post',
    path: '/trips/{id}/stops/{tripStopId}/depart',
    tag: TAG,
    summary: '«Salí de [destino]», en la vuelta: solo con todos los de ese destino marcados (V-18, RN-47).',
    auth: true,
    body: tripStopActionRequestSchema,
    responses: {
      200: { description: 'El viaje', schema: tripSchema },
      409: {
        description:
          'PASSENGERS_UNMARKED: falta marcar a alguien. NOT_A_DESTINATION, WRONG_DIRECTION (es de la ida) o TRIP_CLOSED: el viaje ya terminó o se canceló',
      },
    },
  },
  {
    method: 'get',
    path: '/trips/{id}/pending',
    tag: TAG,
    summary: 'Lo que quedó sin marcar, para la confirmación de terminar (V-09, RN-44).',
    auth: true,
    responses: {
      200: { description: 'Pasajeros y destinos sin marcar', schema: tripPendingSchema },
    },
  },
  {
    method: 'post',
    path: '/trips/{id}/finish',
    tag: TAG,
    summary: 'Termina el viaje. Repetirlo no cambia nada (V-09, RN-44).',
    auth: true,
    responses: {
      200: { description: 'El viaje', schema: tripSchema },
      409: { description: 'TRIP_CLOSED: se había cancelado' },
    },
  },
  {
    method: 'post',
    path: '/trips/{id}/cancel',
    tag: TAG,
    summary: 'Cancela el viaje, con motivo opcional. Ya no acepta marcas (V-10).',
    auth: true,
    body: cancelTripRequestSchema,
    responses: {
      200: { description: 'El viaje', schema: tripSchema },
      409: { description: 'TRIP_CLOSED: ya había terminado' },
    },
  },
  {
    method: 'post',
    path: '/trips/{id}/locations',
    tag: TAG,
    summary:
      'Un lote de puntos del GPS, también de la cola sin señal. Un terminado acepta los atrasados; uno cancelado, no (V-12, V-13, RN-44).',
    auth: true,
    body: tripLocationsRequestSchema,
    responses: {
      200: { description: 'Cuántos quedaron guardados (sin repetidos)', schema: tripLocationsResultSchema },
      409: { description: 'TRIP_CLOSED: el viaje se canceló' },
    },
  },
  {
    method: 'get',
    path: '/trips/{id}/locations',
    tag: TAG,
    summary: 'El camino recorrido, con kilómetros y duración (H-01).',
    auth: true,
    responses: {
      200: { description: 'Los puntos en orden', schema: tripPathSchema },
    },
  },
  {
    method: 'get',
    path: '/trips',
    tag: TAG,
    summary:
      'El historial, del más nuevo al más viejo, filtrado por fechas, recorrido, destino y conductor. El conductor ve solo los suyos (V-16, H-07).',
    auth: true,
    responses: {
      200: { description: 'Los viajes, con cuántos pasajeros quedaron en cada estado', schema: tripListSchema },
    },
  },
  {
    method: 'get',
    path: '/trips/in-progress',
    tag: TAG,
    summary:
      'La flota en vivo: los viajes en curso de la empresa, con su progreso y la última posición del GPS (E-10).',
    auth: true,
    responses: {
      200: { description: 'Los viajes en curso, del más nuevo al más viejo', schema: fleetSchema },
    },
  },
];
