import { companySchema, type UpdateCompanyRequest } from '@micros/shared';
import { request } from './client';

/** La empresa activa (E-01). */
export const companyApi = {
  get: () => request('GET', '/companies/current', { schema: companySchema }),
  update: (body: UpdateCompanyRequest) => request('PATCH', '/companies/current', { body, schema: companySchema }),
};
