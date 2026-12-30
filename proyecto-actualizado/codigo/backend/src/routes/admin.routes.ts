import { Router } from 'express';
import {
  adminCompanyListSchema,
  adminCompanySchema,
  closePriceTierRequestSchema,
  companySessionResponseSchema,
  createPriceTierRequestSchema,
  priceTierListSchema,
  priceTierSchema,
} from '@micros/shared';
import { createAdminMembershipController } from '../controllers/admin-membership.controller';
import { createAdminCompanyController } from '../controllers/admin-company.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /admin (doc 8, módulo 19): lo del administrador del sistema entre todas las empresas. */
export function createAdminRouter(services: Services): Router {
  const companies = createAdminCompanyController(services.companies);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/companies', authorize(services.permissions, 'admin.company.list'), companies.list);
  router.get('/companies/:id', authorize(services.permissions, 'admin.company.read'), companies.get);
  router.post('/companies/:id/enter', authorize(services.permissions, 'admin.company.enter'), companies.enter);
  const membership = createAdminMembershipController(services.priceTiers);
  router.get('/price-tiers', authorize(services.permissions, 'admin.priceTier.list'), membership.listPriceTiers);
  router.post('/price-tiers', authorize(services.permissions, 'admin.priceTier.create'), membership.createPriceTier);
  router.post(
    '/price-tiers/:id/close',
    authorize(services.permissions, 'admin.priceTier.close'),
    membership.closePriceTier,
  );
  return router;
}

const TAG = 'Administración del sistema';

export const adminDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/admin/companies',
    tag: TAG,
    summary:
      'Todas las empresas, por nombre, con su estado, si la membresía está al día o vencida, los pasajeros activos y los conductores. Filtros: `status` y `membership` (`UP_TO_DATE` u `OVERDUE`) (P-03).',
    auth: true,
    responses: { 200: { description: 'Empresas', schema: adminCompanyListSchema } },
  },
  {
    method: 'get',
    path: '/admin/companies/{id}',
    tag: TAG,
    summary: 'Una empresa, con lo mismo que el listado (P-03).',
    auth: true,
    responses: { 200: { description: 'La empresa', schema: adminCompanySchema }, 404: { description: 'No existe' } },
  },
  {
    method: 'post',
    path: '/admin/companies/{id}/enter',
    tag: TAG,
    summary:
      'El administrador del sistema entra a una empresa, en cualquier estado: devuelve tokens con ella como empresa activa y la usa como su administrador. La entrada queda en el registro de cambios (P-12, RN-06, D-15).',
    auth: true,
    responses: {
      200: { description: 'Tokens con la empresa activa', schema: companySessionResponseSchema },
      403: { description: 'No es administrador del sistema (FORBIDDEN)' },
      404: { description: 'La empresa no existe' },
    },
  },
  {
    method: 'get',
    path: '/admin/price-tiers',
    tag: TAG,
    summary: 'Las franjas de precio de la membresía, vigentes y cerradas (P-05).',
    auth: true,
    responses: { 200: { description: 'Franjas', schema: priceTierListSchema } },
  },
  {
    method: 'post',
    path: '/admin/price-tiers',
    tag: TAG,
    summary:
      'Crea una franja: de cuántos a cuántos pasajeros (sin tope: null), el precio por mes en dólares y desde qué día vale. 409 PRICE_TIER_OVERLAP si se cruza con otra (RN-11).',
    auth: true,
    body: createPriceTierRequestSchema,
    responses: {
      201: { description: 'Creada', schema: priceTierSchema },
      409: { description: 'Se cruza con otra franja (PRICE_TIER_OVERLAP)' },
    },
  },
  {
    method: 'post',
    path: '/admin/price-tiers/{id}/close',
    tag: TAG,
    summary:
      'Cierra una franja: `validTo` es el último día en que vale. 409 PRICE_TIER_CLOSED si ya estaba cerrada (RN-11).',
    auth: true,
    body: closePriceTierRequestSchema,
    responses: {
      200: { description: 'Cerrada', schema: priceTierSchema },
      409: { description: 'Ya estaba cerrada (PRICE_TIER_CLOSED)' },
    },
  },
];
