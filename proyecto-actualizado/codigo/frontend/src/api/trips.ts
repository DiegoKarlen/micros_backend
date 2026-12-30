import { tripListSchema, type ExportTripsQuery } from '@micros/shared';
import { download, query, request } from './client';

export const tripsApi = {
  /** El historial de la empresa, del más nuevo al más viejo (H-07). */
  list: (filters: ExportTripsQuery & { page: number }) =>
    request('GET', `/trips${query(filters)}`, { schema: tripListSchema }),
  /** Todo lo filtrado, sin páginas, en Excel (H-07). */
  export: (filters: ExportTripsQuery) => download(`/trips/export${query(filters)}`),
};
