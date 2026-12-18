import { Router } from 'express';
import {
  assignPassengersRequestSchema,
  createRouteRequestSchema,
  createStopRequestSchema,
  routeAssignmentListSchema,
  routeDaySchema,
  routeDetailSchema,
  routeListSchema,
  setRouteDestinationsRequestSchema,
  setStopOrderRequestSchema,
  updateAssignmentRequestSchema,
  updateRouteRequestSchema,
  updateStopRequestSchema,
} from '@micros/shared';
import { createRouteController } from '../controllers/route.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /routes (doc 8, módulo 11): recorridos, sus paradas y sus pasajeros. */
export function createRouteRouter(services: Services): Router {
  const controller = createRouteController(services);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', can('route.list'), controller.list);
  router.post('/', can('route.create'), controller.create);
  router.get('/:id', can('route.read'), controller.get);
  router.get('/:id/day', can('route.readDay'), controller.getDay);
  router.patch('/:id', can('route.update'), controller.update);
  router.put('/:id/destinations', can('route.setDestinations'), controller.setDestinations);
  router.get('/:id/passengers', can('route.listPassengers'), controller.listPassengers);
  router.post('/:id/passengers', can('route.assignPassengers'), controller.assignPassengers);
  router.patch('/:id/passengers/:passengerId', can('route.updateAssignment'), controller.updateAssignment);
  router.delete('/:id/passengers/:passengerId', can('route.removePassenger'), controller.removePassenger);
  router.put('/:id/stops/order', can('route.setStopOrder'), controller.setStopOrder);
  router.post('/:id/stops', can('route.createStop'), controller.createStop);
  router.patch('/:id/stops/:stopId', can('route.updateStop'), controller.updateStop);
  router.delete('/:id/stops/:stopId', can('route.removeStop'), controller.removeStop);
  router.post('/:id/confirm', can('route.confirm'), controller.confirm);
  router.post('/:id/activate', can('route.activate'), controller.setActive(true));
  router.post('/:id/deactivate', can('route.deactivate'), controller.setActive(false));
  router.delete('/:id', can('route.delete'), controller.delete);
  return router;
}

const TAG = 'Recorridos';

export const routesDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/routes',
    tag: TAG,
    summary: 'Los recorridos, por hora de salida, con filtros. El conductor recibe solo los suyos (R-17).',
    auth: true,
    responses: {
      200: { description: 'Los recorridos', schema: routeListSchema },
    },
  },
  {
    method: 'post',
    path: '/routes',
    tag: TAG,
    summary: 'Crea un borrador; con roundTrip, la ida y la vuelta enlazadas. Devuelve la ida (R-04, R-05).',
    auth: true,
    body: createRouteRequestSchema,
    responses: {
      201: { description: 'El borrador', schema: routeDetailSchema },
    },
  },
  {
    method: 'get',
    path: '/routes/{id}',
    tag: TAG,
    summary: 'El recorrido completo: destinos, paradas en orden con su hora, y ocupación (R-01, R-06, R-10).',
    auth: true,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'get',
    path: '/routes/{id}/day',
    tag: TAG,
    summary: 'Cómo queda un día: por dónde pasa, quién viaja y cuántos van en cada tramo (R-15).',
    auth: true,
    responses: {
      200: { description: 'El día', schema: routeDaySchema },
    },
  },
  {
    method: 'patch',
    path: '/routes/{id}',
    tag: TAG,
    summary: 'Nombre, días, hora de salida, vehículo, conductor y paso del asistente (R-06, R-07).',
    auth: true,
    body: updateRouteRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'put',
    path: '/routes/{id}/destinations',
    tag: TAG,
    summary: 'Reemplaza los destinos, en ese orden, con su hora de entrada y de salida (R-12).',
    auth: true,
    body: setRouteDestinationsRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'get',
    path: '/routes/{id}/passengers',
    tag: TAG,
    summary: 'Los pasajeros asignados, con sus fechas (R-08).',
    auth: true,
    responses: {
      200: { description: 'Los asignados', schema: routeAssignmentListSchema },
    },
  },
  {
    method: 'post',
    path: '/routes/{id}/passengers',
    tag: TAG,
    summary: 'Suma pasajeros. Sus paradas se crean solas donde menos desvían (R-02, R-04, R-08).',
    auth: true,
    body: assignPassengersRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
      409: {
        description:
          'PASSENGER_NOT_ASSIGNABLE: alguno no está listo o no viaja en este recorrido; fields dice cuál y por qué',
      },
    },
  },
  {
    method: 'patch',
    path: '/routes/{id}/passengers/{passengerId}',
    tag: TAG,
    summary: 'Cambia desde y hasta cuándo va (R-08).',
    auth: true,
    body: updateAssignmentRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'delete',
    path: '/routes/{id}/passengers/{passengerId}',
    tag: TAG,
    summary: 'Lo saca del recorrido. Si su parada queda vacía, se va (R-02).',
    auth: true,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'put',
    path: '/routes/{id}/stops/order',
    tag: TAG,
    summary: 'Guarda el orden de las paradas y calcula las horas de nuevo (R-01).',
    auth: true,
    body: setStopOrderRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'post',
    path: '/routes/{id}/stops',
    tag: TAG,
    summary: 'Crea una parada a mano, con los pasajeros que suben ahí (R-16).',
    auth: true,
    body: createStopRequestSchema,
    responses: {
      201: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'patch',
    path: '/routes/{id}/stops/{stopId}',
    tag: TAG,
    summary: 'Nombre, ubicación u hora de una parada (R-06, R-16).',
    auth: true,
    body: updateStopRequestSchema,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
    },
  },
  {
    method: 'delete',
    path: '/routes/{id}/stops/{stopId}',
    tag: TAG,
    summary: 'Borra una parada vacía.',
    auth: true,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
      409: { description: 'STOP_NOT_EMPTY: suben pasajeros ahí' },
    },
  },
  {
    method: 'post',
    path: '/routes/{id}/confirm',
    tag: TAG,
    summary: 'Confirma el borrador; si la vuelta también es borrador, los dos (R-04).',
    auth: true,
    responses: {
      200: { description: 'El recorrido, activo', schema: routeDetailSchema },
      409: { description: 'ROUTE_INCOMPLETE: faltan datos, en fields; ROUTE_NOT_DRAFT: ya estaba confirmado' },
    },
  },
  {
    method: 'post',
    path: '/routes/{id}/activate',
    tag: TAG,
    summary: 'Lo vuelve a activar (R-17).',
    auth: true,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
      409: { description: 'ROUTE_DRAFT: todavía es un borrador' },
    },
  },
  {
    method: 'post',
    path: '/routes/{id}/deactivate',
    tag: TAG,
    summary: 'Lo desactiva (R-17).',
    auth: true,
    responses: {
      200: { description: 'El recorrido', schema: routeDetailSchema },
      409: { description: 'ROUTE_DRAFT: todavía es un borrador' },
    },
  },
  {
    method: 'delete',
    path: '/routes/{id}',
    tag: TAG,
    summary: 'Borra un borrador o un recorrido sin viajes (RN-32).',
    auth: true,
    responses: {
      204: { description: 'Borrado' },
      409: { description: 'ROUTE_IN_USE: tuvo viajes o mensajes' },
    },
  },
];
