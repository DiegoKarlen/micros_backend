import { Router } from 'express';
import { feeSettingsSchema, updateFeeSettingsRequestSchema } from '@micros/shared';
import { createFeeController } from '../controllers/fee.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /fees (doc 8, módulo 16): las mensualidades de las familias (C-01 a C-12). */
export function createFeeRouter(services: Services): Router {
  const controller = createFeeController(services.fees);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/settings', can('fee.settings.read'), controller.settings);
  router.put('/settings', can('fee.settings.update'), controller.updateSettings);
  return router;
}

const TAG = 'Mensualidades';

export const feeDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/fees/settings',
    tag: TAG,
    summary:
      'La configuración del módulo: si está prendido, el día de vencimiento, los recordatorios y lo que puede el conductor (C-01).',
    auth: true,
    responses: { 200: { description: 'Configuración', schema: feeSettingsSchema } },
  },
  {
    method: 'put',
    path: '/fees/settings',
    tag: TAG,
    summary:
      'Prende o apaga el módulo y guarda su configuración. Apagado, los datos quedan (C-01, C-02, C-06, C-07, C-12).',
    auth: true,
    body: updateFeeSettingsRequestSchema,
    responses: { 200: { description: 'Configuración guardada', schema: feeSettingsSchema } },
  },
];
