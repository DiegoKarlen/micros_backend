import {
  destinationListSchema,
  destinationSchema,
  placeListSchema,
  type CreateDestinationRequest,
} from '@micros/shared';
import { query, request } from './client';

export type Point = { lat: number; lng: number };

export const destinationsApi = {
  list: (filters: { search: string; active: boolean; page: number }) =>
    request('GET', `/destinations${query(filters)}`, { schema: destinationListSchema }),
  /** Los activos, para elegir uno. */
  options: () =>
    request('GET', `/destinations${query({ active: true, pageSize: 100 })}`, { schema: destinationListSchema }),
  /** También los desactivados, para buscar en lo que ya pasó. */
  all: () => request('GET', `/destinations${query({ pageSize: 100 })}`, { schema: destinationListSchema }),
  create: (body: CreateDestinationRequest) => request('POST', '/destinations', { body, schema: destinationSchema }),
  update: (id: string, body: CreateDestinationRequest) =>
    request('PATCH', `/destinations/${id}`, { body, schema: destinationSchema }),
  setActive: (id: string, active: boolean) =>
    request('POST', `/destinations/${id}/${active ? 'activate' : 'deactivate'}`),
};

export const placesApi = {
  /** Lugares por nombre o dirección, primero los cercanos a `near` (R-14). */
  search: (search: string, near?: Point) =>
    request('GET', `/places${query({ search, lat: near?.lat, lng: near?.lng })}`, { schema: placeListSchema }),
};
