import { routeDaySchema, routeDetailSchema, routeListSchema, type RouteStatus } from '@micros/shared';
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
};
