import {
  routeAssignmentListSchema,
  routeDaySchema,
  routeDetailSchema,
  routeListSchema,
  type CreateRouteRequest,
  type RouteStatus,
  type SetRouteDestinationsRequest,
  type UpdateRouteRequest,
} from '@micros/shared';
import { query, request } from './client';

export const routesApi = {
  list: (filters: { status?: RouteStatus; page: number }) =>
    request('GET', `/routes${query(filters)}`, { schema: routeListSchema }),
  get: (id: string) => request('GET', `/routes/${id}`, { schema: routeDetailSchema }),
  /** Cómo queda un día puntual (R-15). */
  day: (id: string, date: string) => request('GET', `/routes/${id}/day${query({ date })}`, { schema: routeDaySchema }),
  /** Todas las paradas, en el orden nuevo (R-01). */
  setStopOrder: (id: string, stopIds: string[]) =>
    request('PUT', `/routes/${id}/stops/order`, { body: { stopIds }, schema: routeDetailSchema }),
  setActive: (id: string, active: boolean) =>
    request('POST', `/routes/${id}/${active ? 'activate' : 'deactivate'}`, { schema: routeDetailSchema }),
  remove: (id: string) => request('DELETE', `/routes/${id}`),
  /** Un borrador; con ida y vuelta devuelve la ida (R-04, R-05). */
  create: (body: Partial<CreateRouteRequest>) => request('POST', '/routes', { body, schema: routeDetailSchema }),
  update: (id: string, body: UpdateRouteRequest) =>
    request('PATCH', `/routes/${id}`, { body, schema: routeDetailSchema }),
  setDestinations: (id: string, body: SetRouteDestinationsRequest) =>
    request('PUT', `/routes/${id}/destinations`, { body, schema: routeDetailSchema }),
  passengers: (id: string) => request('GET', `/routes/${id}/passengers`, { schema: routeAssignmentListSchema }),
  assign: (id: string, passengerIds: string[]) =>
    request('POST', `/routes/${id}/passengers`, { body: { passengerIds }, schema: routeDetailSchema }),
  unassign: (id: string, passengerId: string) =>
    request('DELETE', `/routes/${id}/passengers/${passengerId}`, { schema: routeDetailSchema }),
  confirm: (id: string) => request('POST', `/routes/${id}/confirm`, { schema: routeDetailSchema }),
};
