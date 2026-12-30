import { tripListSchema, tripPathSchema, tripSchema, type ExportTripsQuery } from '@micros/shared';
import { download, query, request } from './client';

export const tripsApi = {
  /** El historial de la empresa, del más nuevo al más viejo (H-07). */
  list: (filters: ExportTripsQuery & { page: number }) =>
    request('GET', `/trips${query(filters)}`, { schema: tripListSchema }),
  /** Un viaje con sus paradas y lo que se marcó de cada pasajero (H-01). */
  get: (id: string) => request('GET', `/trips/${id}`, { schema: tripSchema }),
  /** El camino del GPS, con sus kilómetros y su duración (H-01). */
  path: (id: string) => request('GET', `/trips/${id}/locations`, { schema: tripPathSchema }),
  /** Todo lo filtrado, sin páginas, en Excel (H-07). */
  export: (filters: ExportTripsQuery) => download(`/trips/export${query(filters)}`),
};
