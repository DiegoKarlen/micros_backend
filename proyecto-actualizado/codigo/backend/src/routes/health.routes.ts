import { Router } from 'express';
import { healthResponseSchema } from '@micros/shared';
import { createHealthController } from '../controllers/health.controller';
import type { HealthService } from '../services/health.service';
import type { RouteDoc } from '../lib/openapi';

export function createHealthRouter(service: HealthService): Router {
  const controller = createHealthController(service);
  const router = Router();
  router.get('/', controller.get);
  return router;
}

/** Documentación OpenAPI de las rutas de este módulo. */
export const healthDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/health',
    tag: 'Salud',
    summary: 'Responde si la API y la base están bien. Para el monitoreo (RNF-16).',
    responses: {
      200: { description: 'La API y la base andan', schema: healthResponseSchema },
      503: { description: 'La base no responde', schema: healthResponseSchema },
    },
  },
];
