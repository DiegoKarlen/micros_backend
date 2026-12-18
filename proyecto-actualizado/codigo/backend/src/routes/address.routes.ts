import { Router } from 'express';
import { addressChangeListSchema, addressSchema, updateAddressRequestSchema } from '@micros/shared';
import { createAddressController } from '../controllers/address.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /addresses (doc 8, módulo 10): cambiar un domicilio y los cambios que esperan a la empresa (E-14). */
export function createAddressRouter(services: Services): Router {
  const controller = createAddressController(services.addresses);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/pending-changes', can('address.listPendingChanges'), controller.listPendingChanges);
  router.post('/pending-changes/:id/accept', can('address.acceptChange'), controller.accept);
  router.post('/pending-changes/:id/reject', can('address.rejectChange'), controller.reject);
  router.patch('/:id', can('address.update'), controller.update);
  router.delete('/:id', can('address.deactivate'), controller.deactivate);
  return router;
}

const TAG = 'Familias y domicilios';

export const addressDocs: RouteDoc[] = [
  {
    method: 'patch',
    path: '/addresses/{id}',
    tag: TAG,
    summary:
      'Cambia el nombre corto (enseguida) o la ubicación. Si la cambia la familia con un pasajero ya asignado, espera en pendingChange y vale la anterior (E-14, RN-23).',
    auth: true,
    body: updateAddressRequestSchema,
    responses: { 200: { description: 'El domicilio', schema: addressSchema } },
  },
  {
    method: 'delete',
    path: '/addresses/{id}',
    tag: TAG,
    summary: 'Lo desactiva, si nada lo usa (E-05).',
    auth: true,
    responses: {
      204: { description: 'Quitado' },
      409: {
        description:
          'ADDRESS_IN_USE: lo usa un plan, una parada o un día; LAST_ADDRESS: es el único de una familia con un pasajero listo',
      },
    },
  },
  {
    method: 'get',
    path: '/addresses/pending-changes',
    tag: TAG,
    summary:
      'Los domicilios nuevos o cambiados que esperan que la empresa los acepte, del más viejo al más nuevo (E-14).',
    auth: true,
    responses: { 200: { description: 'Cambios pendientes', schema: addressChangeListSchema } },
  },
  {
    method: 'post',
    path: '/addresses/pending-changes/{id}/accept',
    tag: TAG,
    summary: 'Acepta el domicilio nuevo o el cambio (E-14).',
    auth: true,
    responses: { 200: { description: 'El domicilio', schema: addressSchema } },
  },
  {
    method: 'post',
    path: '/addresses/pending-changes/{id}/reject',
    tag: TAG,
    summary: 'Lo rechaza: sigue la ubicación anterior; un domicilio nuevo no se usa (E-14).',
    auth: true,
    responses: { 204: { description: 'Rechazado' } },
  },
];
