import { Router, type RequestHandler } from 'express';
import type { Services } from '../services';
import type { RouteDoc } from '../lib/openapi';
import { accountDocs, createAccountRouter } from './account.routes';
import { authDocs, createAuthRouter } from './auth.routes';
import { createDocsRouter } from './docs.routes';
import { createHealthRouter, healthDocs } from './health.routes';

/** Documentación de todas las rutas. Cada módulo nuevo suma la suya acá. */
export const routeDocs: RouteDoc[] = [...authDocs, ...accountDocs, ...healthDocs];

/** Router de /api/v1: una ruta base por recurso (doc 8). */
export function createApiRouter(services: Services, options: { docs: boolean; strictLimiter: RequestHandler }): Router {
  const router = Router();
  router.use('/auth', createAuthRouter(services, options.strictLimiter));
  router.use('/me', createAccountRouter(services));
  router.use('/health', createHealthRouter(services.health));
  if (options.docs) router.use('/docs', createDocsRouter(routeDocs));
  return router;
}
