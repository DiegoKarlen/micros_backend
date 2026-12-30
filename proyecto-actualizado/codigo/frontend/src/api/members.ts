import { memberListSchema, memberSchema, type MemberRole, type MemberStatus } from '@micros/shared';
import { query, request } from './client';

export const membersApi = {
  /** Los administradores o los conductores de la empresa, en uso o dados de baja (E-02). */
  list: (filters: { role: MemberRole; status: MemberStatus; page?: number; pageSize?: number }) =>
    request('GET', `/members${query(filters)}`, { schema: memberListSchema }),
  /** Baja del vínculo con la empresa: no borra la cuenta (RN-09). */
  deactivate: (id: string) => request('DELETE', `/members/${id}`),
  reactivate: (id: string) => request('PATCH', `/members/${id}`, { body: { status: 'ACTIVE' }, schema: memberSchema }),
  /** «Yo manejo»: el administrador se suma como conductor, con la misma cuenta (E-02). */
  driveMyself: () => request('POST', '/members/drive-myself', { schema: memberSchema }),
};
