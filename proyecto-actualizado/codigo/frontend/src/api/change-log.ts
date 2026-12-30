import { changeLogListSchema, type ListChangeLogQuery } from '@micros/shared';
import { query, request } from './client';

export const changeLogApi = {
  /** Las bajas y los cambios de la empresa, del más nuevo al más viejo (E-09). */
  list: (filters: Partial<ListChangeLogQuery>) =>
    request('GET', `/change-log${query(filters)}`, { schema: changeLogListSchema }),
};
