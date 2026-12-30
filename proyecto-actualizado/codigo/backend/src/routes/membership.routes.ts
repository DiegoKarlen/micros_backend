import { Router } from 'express';
import { membershipMonthListSchema } from '@micros/shared';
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
  router.get('/months', authorize(services.permissions, 'membership.months'), controller.months);
  return router;
}

export const membershipDocs: RouteDoc[] = [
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
