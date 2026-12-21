import {
  addressChangeListSchema,
  addressSchema,
  familySchema,
  type CreateAddressRequest,
  type UpdateAddressRequest,
} from '@micros/shared';
import { request } from './client';

export const familiesApi = {
  get: (id: string) => request('GET', `/families/${id}`, { schema: familySchema }),
  /** Último paso de la carga: los que esperaban a la familia quedan listos para asignar (E-13). */
  confirmDetails: (id: string) => request('POST', `/families/${id}/confirm-details`, { schema: familySchema }),
  addAddress: (id: string, body: CreateAddressRequest) =>
    request('POST', `/families/${id}/addresses`, { body, schema: addressSchema }),
};

export const addressesApi = {
  update: (id: string, body: UpdateAddressRequest) =>
    request('PATCH', `/addresses/${id}`, { body, schema: addressSchema }),
  remove: (id: string) => request('DELETE', `/addresses/${id}`),
  /** Los que esperan a la empresa (E-14): los más viejos y cuántos hay. Al resolverlos aparecen los que siguen. */
  changes: () => request('GET', '/addresses/pending-changes', { schema: addressChangeListSchema }),
  accept: (changeId: string) =>
    request('POST', `/addresses/pending-changes/${changeId}/accept`, { schema: addressSchema }),
  reject: (changeId: string) => request('POST', `/addresses/pending-changes/${changeId}/reject`),
};
