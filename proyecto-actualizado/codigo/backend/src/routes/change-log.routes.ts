import { Router } from 'express';
import { changeLogListSchema } from '@micros/shared';
import { createChangeLogController } from '../controllers/change-log.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /change-log (doc 8, módulo 18): las bajas y cambios de la empresa activa, solo para leer (E-09). */
export function createChangeLogRouter(services: Services): Router {
  const controller = createChangeLogController(services.changeLog);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/', authorize(services.permissions, 'changeLog.list'), controller.list);
  return router;
}

export const changeLogDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/change-log',
    tag: 'Registro de cambios',
    summary:
      'Bajas y cambios de la empresa, del más nuevo al más viejo, con quién y cuándo y el valor anterior y el nuevo. Filtros por entidad y por fechas (días de la empresa, inclusive), paginado (E-09, RN-71).',
    auth: true,
    responses: { 200: { description: 'Registro de cambios', schema: changeLogListSchema } },
  },
];
