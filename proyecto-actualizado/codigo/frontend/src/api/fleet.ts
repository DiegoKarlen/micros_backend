import { memberListSchema, vehicleListSchema, vehicleSchema, type CreateVehicleRequest } from '@micros/shared';
import { query, request } from './client';

export const vehiclesApi = {
  list: (filters: { active: boolean; page: number }) =>
    request('GET', `/vehicles${query(filters)}`, { schema: vehicleListSchema }),
  create: (body: CreateVehicleRequest) => request('POST', '/vehicles', { body, schema: vehicleSchema }),
  update: (id: string, body: CreateVehicleRequest) =>
    request('PATCH', `/vehicles/${id}`, { body, schema: vehicleSchema }),
  setActive: (id: string, active: boolean) => request('POST', `/vehicles/${id}/${active ? 'activate' : 'deactivate'}`),
};

export const driversApi = {
  /** Los conductores activos, para elegir uno. */
  list: () =>
    request('GET', `/members${query({ role: 'DRIVER', status: 'ACTIVE', pageSize: 100 })}`, {
      schema: memberListSchema,
    }),
};
