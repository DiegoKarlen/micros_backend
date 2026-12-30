import { Router } from 'express';
import {
  adminCompanyListSchema,
  adminCompanySchema,
  closePriceTierRequestSchema,
  companySessionResponseSchema,
  updateCompanyStatusRequestSchema,
  createPriceTierRequestSchema,
  priceTierListSchema,
  priceTierSchema,
  publishTermsRequestSchema,
  termsAcceptanceListSchema,
  termsVersionSchema,
  adminTermsListSchema,
  parameterListSchema,
  parameterSchema,
  updateParameterRequestSchema,
  pushDeliveryListSchema,
  adminFleetSchema,
  membershipMonthListSchema,
  membershipMonthSchema,
  recordMembershipPaymentRequestSchema,
} from '@micros/shared';
import { createAdminMembershipController } from '../controllers/admin-membership.controller';
import { createAdminCompanyController } from '../controllers/admin-company.controller';
import { createAdminSystemController } from '../controllers/admin-system.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /admin (doc 8, módulo 19): lo del administrador del sistema entre todas las empresas. */
export function createAdminRouter(services: Services): Router {
  const companies = createAdminCompanyController(services.companies, services.trips);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/companies', authorize(services.permissions, 'admin.company.list'), companies.list);
  router.get('/trips-in-progress', authorize(services.permissions, 'admin.trip.fleet'), companies.fleet);
  router.get('/companies/:id', authorize(services.permissions, 'admin.company.read'), companies.get);
  router.patch(
    '/companies/:id/status',
    authorize(services.permissions, 'admin.company.setStatus'),
    companies.setStatus,
  );
  router.post('/companies/:id/enter', authorize(services.permissions, 'admin.company.enter'), companies.enter);
  const membership = createAdminMembershipController(services.priceTiers, services.membership);
  router.get('/memberships', authorize(services.permissions, 'admin.membership.list'), membership.listMonths);
  router.post(
    '/memberships/:id/payments',
    authorize(services.permissions, 'admin.membership.pay'),
    membership.recordPayment,
  );
  router.get('/price-tiers', authorize(services.permissions, 'admin.priceTier.list'), membership.listPriceTiers);
  router.post('/price-tiers', authorize(services.permissions, 'admin.priceTier.create'), membership.createPriceTier);
  router.post(
    '/price-tiers/:id/close',
    authorize(services.permissions, 'admin.priceTier.close'),
    membership.closePriceTier,
  );
  const system = createAdminSystemController(services.parameters, services.terms, services.push);
  router.get('/push-deliveries', authorize(services.permissions, 'admin.push.list'), system.pushDeliveries);
  router.get('/parameters', authorize(services.permissions, 'admin.parameter.list'), system.listParameters);
  router.put('/parameters/:key', authorize(services.permissions, 'admin.parameter.update'), system.updateParameter);
  router.get('/terms', authorize(services.permissions, 'admin.terms.list'), system.listTerms);
  router.post('/terms', authorize(services.permissions, 'admin.terms.publish'), system.publishTerms);
  router.get(
    '/terms/:id/acceptances',
    authorize(services.permissions, 'admin.terms.acceptances'),
    system.termsAcceptances,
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
    method: 'patch',
    path: '/admin/companies/{id}/status',
    tag: TAG,
    summary:
      'Cambia el estado de una empresa: `SUSPENDED`, `INACTIVE` (de baja) o `ACTIVE` (reactiva una suspendida o de baja; vuelve a prueba si la prueba no terminó). Tiene efecto inmediato: nadie entra y se corta el tiempo real; el conductor con un viaje en curso lo puede terminar, pero no iniciar otro. Queda en el registro de cambios (P-02, RN-05, D-56).',
    auth: true,
    body: updateCompanyStatusRequestSchema,
    responses: {
      200: { description: 'La empresa, con su estado nuevo', schema: adminCompanySchema },
      404: { description: 'No existe' },
    },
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
  {
    method: 'get',
    path: '/admin/trips-in-progress',
    tag: TAG,
    summary:
      'Los viajes en curso de todas las empresas, por nombre de empresa y del más nuevo al más viejo, cada uno con su empresa, su progreso y su última posición. `companyId` filtra por una empresa (P-13).',
    auth: true,
    responses: { 200: { description: 'Viajes en curso', schema: adminFleetSchema } },
  },
  {
    method: 'get',
    path: '/admin/memberships',
    tag: TAG,
    summary:
      'Los meses de membresía de todas las empresas, del más nuevo al más viejo y por nombre. Filtros: `month` (AAAA-MM, el mes en que empieza) y `status` (`IN_PROGRESS`, `UNPAID` o `PAID`) (P-07).',
    auth: true,
    responses: { 200: { description: 'Meses', schema: membershipMonthListSchema } },
  },
  {
    method: 'post',
    path: '/admin/memberships/{id}/payments',
    tag: TAG,
    summary:
      'Registra a mano el pago de un mes: `paidOn` (hoy si no viene, nunca un día que no llegó) y `reference`. Si la empresa estaba suspendida por falta de pago y ya no debe nada, se reactiva en el momento; suspendida a mano, no (P-18, P-16, RN-12, D-56).',
    auth: true,
    body: recordMembershipPaymentRequestSchema,
    responses: {
      200: { description: 'El mes, pagado', schema: membershipMonthSchema },
      404: { description: 'No existe' },
      409: { description: 'Ya estaba pagado (MEMBERSHIP_ALREADY_PAID)' },
    },
  },
  {
    method: 'get',
    path: '/admin/push-deliveries',
    tag: TAG,
    summary:
      'Los envíos de push de todas las empresas, del más nuevo al más viejo, con lo que contestó el servicio, la empresa, la persona, el tipo de celular y el aviso (sin el token). `status` filtra (`FAILED` para los fallidos); `page` y `pageSize` (hasta 100) (N-14).',
    auth: true,
    responses: { 200: { description: 'Envíos', schema: pushDeliveryListSchema } },
  },
  {
    method: 'get',
    path: '/admin/parameters',
    tag: TAG,
    summary:
      'Los parámetros de la tabla del doc 5, en su orden, con el valor actual, el de por defecto, la unidad, el rango y quién lo cambió por última vez (P-09).',
    auth: true,
    responses: { 200: { description: 'Parámetros', schema: parameterListSchema } },
  },
  {
    method: 'put',
    path: '/admin/parameters/{key}',
    tag: TAG,
    summary:
      'Cambia un parámetro: un número entero dentro de su rango. El cambio queda en el registro de cambios y vale desde el próximo minuto (P-09, D-56).',
    auth: true,
    body: updateParameterRequestSchema,
    responses: {
      200: { description: 'Cambiado', schema: parameterSchema },
      400: { description: 'Fuera de su rango (VALIDATION_ERROR)' },
      404: { description: 'No es un parámetro de la tabla' },
    },
  },
  {
    method: 'get',
    path: '/admin/terms',
    tag: TAG,
    summary:
      'Las versiones publicadas de términos, privacidad y consentimiento, de la más nueva a la más vieja, con quién la publicó y cuántos la aceptaron (P-19).',
    auth: true,
    responses: { 200: { description: 'Versiones', schema: adminTermsListSchema } },
  },
  {
    method: 'post',
    path: '/admin/terms',
    tag: TAG,
    summary:
      'Publica una versión nueva: el link al texto. Desde ese momento es la vigente de su tipo y se pide aceptarla (P-19, F-02, D-55).',
    auth: true,
    body: publishTermsRequestSchema,
    responses: { 201: { description: 'Publicada', schema: termsVersionSchema } },
  },
  {
    method: 'get',
    path: '/admin/terms/{id}/acceptances',
    tag: TAG,
    summary: 'Quién aceptó esa versión y cuándo, del más nuevo al más viejo (P-19).',
    auth: true,
    responses: {
      200: { description: 'Aceptaciones', schema: termsAcceptanceListSchema },
      404: { description: 'No existe' },
    },
  },
];
