import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import type { RouteDoc } from '../lib/openapi';
import { buildOpenApiDocument } from '../lib/openapi';

/** /api/v1/docs: la documentación OpenAPI navegable y /api/v1/docs/openapi.json. Solo fuera de producción. */
export function createDocsRouter(routes: RouteDoc[]): Router {
  const document = buildOpenApiDocument(routes, '1.0.0');
  const router = Router();
  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.use('/', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: 'MICROS API' }));
  return router;
}
