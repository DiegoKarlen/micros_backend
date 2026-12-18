import { Router } from 'express';
import { addressListSchema, addressSchema, createAddressRequestSchema, familySchema } from '@micros/shared';
import { createAddressController } from '../controllers/address.controller';
import { createFamilyController } from '../controllers/family.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /families (doc 8, módulo 10): la familia, el final del asistente y sus domicilios (F-16, E-05). */
export function createFamilyRouter(services: Services): Router {
  const controller = createFamilyController(services.families);
  const addresses = createAddressController(services.addresses);
  const can = (action: Parameters<typeof authorize>[1]) => authorize(services.permissions, action);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/:id', can('family.read'), controller.get);
  router.post('/:id/confirm-details', can('family.confirmDetails'), controller.confirmDetails);
  router.get('/:id/addresses', can('address.list'), addresses.list);
  router.post('/:id/addresses', can('address.create'), addresses.create);
  return router;
}

const TAG = 'Familias y domicilios';

export const familyDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/families/{id}',
    tag: TAG,
    summary:
      'La familia con sus pasajeros, responsables y domicilios. Un responsable ve solo a los suyos (F-16, RN-26).',
    auth: true,
    responses: { 200: { description: 'La familia', schema: familySchema } },
  },
  {
    method: 'post',
    path: '/families/{id}/confirm-details',
    tag: TAG,
    summary:
      'Último paso del asistente: los pasajeros que esperaban a la familia quedan listos para asignar (F-16, E-12).',
    auth: true,
    responses: {
      200: { description: 'La familia', schema: familySchema },
      409: { description: 'DETAILS_INCOMPLETE: falta un documento o un domicilio aceptado; fields dice cuál' },
    },
  },
  {
    method: 'get',
    path: '/families/{id}/addresses',
    tag: TAG,
    summary: 'Los domicilios de la familia (E-05).',
    auth: true,
    responses: { 200: { description: 'Domicilios', schema: addressListSchema } },
  },
  {
    method: 'post',
    path: '/families/{id}/addresses',
    tag: TAG,
    summary:
      'Agrega un domicilio con nombre corto. Si lo agrega la familia con un pasajero ya asignado, queda PENDING hasta que la empresa lo acepta (F-16, E-13, RN-23).',
    auth: true,
    body: createAddressRequestSchema,
    responses: { 201: { description: 'El domicilio', schema: addressSchema } },
  },
];
