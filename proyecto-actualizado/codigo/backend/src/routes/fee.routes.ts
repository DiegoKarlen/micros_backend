import { Router } from 'express';
import {
  familyFeeSchema,
  feeFamiliesResponseSchema,
  feeSettingsSchema,
  recordFeePaymentRequestSchema,
  updateFamilyFeeRequestSchema,
  updateFeeSettingsRequestSchema,
} from '@micros/shared';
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
  router.get('/families', can('fee.family.list'), controller.families);
  // Antes de /families/:familyId, para que «export» no se lea como un id.
  router.get('/families/export', can('fee.family.export'), controller.exportFamilies);
  router.get('/families/:familyId', can('fee.family.read'), controller.family);
  router.patch('/families/:familyId', can('fee.family.update'), controller.updateFamily);
  router.post('/families/:familyId/payments', can('fee.payment.create'), controller.recordPayment);
  router.delete('/payments/:paymentId', can('fee.payment.undo'), controller.undoPayment);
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
  {
    method: 'get',
    path: '/fees/families',
    tag: TAG,
    summary:
      'Las familias con algún chico activo, con su estado y «debe desde», y el resumen del mes (C-05, C-11). Filtros: `status` (UP_TO_DATE, DUE_SOON u OVERDUE) y `routeId`. El resumen cuenta con el filtro de recorrido, sin el de estado. El conductor, según su permiso (C-12), solo las de sus recorridos.',
    auth: true,
    responses: { 200: { description: 'Listado de cuotas', schema: feeFamiliesResponseSchema } },
  },
  {
    method: 'get',
    path: '/fees/families/export',
    tag: TAG,
    summary: 'El listado de cuotas con los mismos filtros, en Excel (C-05).',
    auth: true,
    responses: {
      200: { description: 'El archivo .xlsx, para bajar (Content-Disposition: attachment)' },
      400: { description: 'VALIDATION_ERROR: un filtro inválido' },
    },
  },
  {
    method: 'get',
    path: '/fees/families/{familyId}',
    tag: TAG,
    summary:
      'La cuota de una familia: estado, «debe desde», próximo vencimiento y pagos. El conductor, según su permiso (C-12), solo las de sus recorridos; el responsable, la suya (C-09, C-10). Con el módulo apagado, 404 (C-01).',
    auth: true,
    responses: { 200: { description: 'Cuota de la familia', schema: familyFeeSchema } },
  },
  {
    method: 'patch',
    path: '/fees/families/{familyId}',
    tag: TAG,
    summary: 'El día de vencimiento propio de la familia; null vuelve al de la empresa (C-02).',
    auth: true,
    body: updateFamilyFeeRequestSchema,
    responses: { 200: { description: 'Cuota de la familia', schema: familyFeeSchema } },
  },
  {
    method: 'post',
    path: '/fees/families/{familyId}/payments',
    tag: TAG,
    summary:
      'Marca como pagado el mes más viejo sin pagar, con la fecha de hoy y una nota opcional (C-04). Sin chicos activos, 409 FEE_NOT_STARTED.',
    auth: true,
    body: recordFeePaymentRequestSchema,
    responses: { 201: { description: 'Cuota de la familia, con el pago', schema: familyFeeSchema } },
  },
  {
    method: 'delete',
    path: '/fees/payments/{paymentId}',
    tag: TAG,
    summary: 'Deshace un pago (C-04). El conductor, solo los que registró él. Repetirlo no cambia nada.',
    auth: true,
    responses: { 200: { description: 'Cuota de la familia', schema: familyFeeSchema } },
  },
];
