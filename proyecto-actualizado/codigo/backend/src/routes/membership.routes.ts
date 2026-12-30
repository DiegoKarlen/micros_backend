import { Router } from 'express';
import { membershipMonthListSchema, membershipPlanSchema } from '@micros/shared';
import { createMembershipController } from '../controllers/membership.controller';
import type { RouteDoc } from '../lib/openapi';
import { requireAuth } from '../middleware/auth';
import { authorize } from '../middleware/authorize';
import type { Services } from '../services';

/** /membership (doc 8, módulo 17): la membresía de la empresa activa con el sistema. */
export function createMembershipRouter(services: Services): Router {
  const controller = createMembershipController(services.membership);
  const router = Router();
  router.use(requireAuth(services.sessions));
  router.get('/plan', authorize(services.permissions, 'membership.plan'), controller.plan);
  router.get('/months', authorize(services.permissions, 'membership.months'), controller.months);
  return router;
}

export const membershipDocs: RouteDoc[] = [
  {
    method: 'get',
    path: '/membership/plan',
    tag: 'Membresía',
    summary:
      '«Tu plan»: pasajeros activos, franja y monto del período en curso (en la prueba, los que le tocarían hoy), días de prueba, próximo vencimiento, si debe un mes vencido y el período en curso (P-17, P-14, RN-10).',
    auth: true,
    responses: { 200: { description: 'Tu plan', schema: membershipPlanSchema } },
  },
  {
    method: 'get',
    path: '/membership/months',
    tag: 'Membresía',
    summary:
      'Los meses de membresía de la empresa, del más nuevo al más viejo: cada uno en curso, sin pagar o pagado, con los pasajeros, la franja, el monto y el pago. No hay saldo (P-07, RN-12).',
    auth: true,
    responses: { 200: { description: 'Meses', schema: membershipMonthListSchema } },
  },
];
