import { Router } from 'express';
import { currentTermsSchema } from '@micros/shared';
import { createTermsController } from '../controllers/terms.controller';
import type { RouteDoc } from '../lib/openapi';
import { optionalAuth, requireAuth } from '../middleware/auth';
import type { Services } from '../services';

/** /terms (doc 8, módulo 3): términos, privacidad y consentimiento (A-15, F-02). */
export function createTermsRouter(services: Services): Router {
  const controller = createTermsController(services.terms);
  const router = Router();
  router.get('/current', optionalAuth(services.sessions), controller.current);
  router.post('/:id/accept', requireAuth(services.sessions), controller.accept);
  return router;
}

const TAG = 'Términos';

export const termsDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/terms/current',
    tag: TAG,
    summary:
      'La versión vigente de los términos, la privacidad y el consentimiento, con el link a su texto. Sin sesión, `accepted` es null; con sesión, `required` dice si esta persona la tiene que aceptar (el consentimiento, solo la familia) y `accepted` si ya lo hizo (A-15, F-02, D-55).',
    auth: false,
    responses: { 200: { description: 'Versiones vigentes', schema: currentTermsSchema } },
  },
  {
    method: 'post',
    path: '/terms/{id}/accept',
    tag: TAG,
    summary: 'Acepta una versión vigente. Repetirlo no cambia nada (F-02, RN-72).',
    auth: true,
    responses: {
      200: { description: 'Las vigentes, con lo aceptado', schema: currentTermsSchema },
      404: { description: 'No existe' },
      409: { description: 'Ya hay una versión más nueva (TERMS_OUTDATED)' },
    },
  },
];
