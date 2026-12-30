import { Router, type RequestHandler } from 'express';
import type { Services } from '../services';
import type { RouteDoc } from '../lib/openapi';
import { accountDocs, createAccountRouter } from './account.routes';
import { addressDocs, createAddressRouter } from './address.routes';
import { adminDocs, createAdminRouter } from './admin.routes';
import { authDocs, createAuthRouter } from './auth.routes';
import { changeLogDocs, createChangeLogRouter } from './change-log.routes';
import { companyDocs, createCompanyRouter } from './company.routes';
import { createDocsRouter } from './docs.routes';
import { createFamilyRouter, familyDocs } from './family.routes';
import { createFeeRouter, feeDocs } from './fee.routes';
import { createMembershipRouter, membershipDocs } from './membership.routes';
import { createMessageRouter, messageDocs } from './message.routes';
import { createQuickMessageRouter, quickMessageDocs } from './quick-message.routes';
import { createNotificationRouter, notificationDocs } from './notification.routes';
import { createHealthRouter, healthDocs } from './health.routes';
import { createInvitationRouter, invitationDocs } from './invitation.routes';
import { createDestinationRouter, destinationDocs } from './destination.routes';
import { createMemberRouter, memberDocs } from './member.routes';
import { createPassengerRouter, passengerDocs } from './passenger.routes';
import { createPlaceRouter, placeDocs } from './place.routes';
import { createRouteRouter, routesDocs } from './route.routes';
import { createTermsRouter, termsDocs } from './terms.routes';
import { createTripRouter, tripDocs } from './trip.routes';
import { createTrackingRouter, trackingDocs } from './tracking.routes';
import { createVehicleRouter, vehicleDocs } from './vehicle.routes';

/** Documentación de todas las rutas. Cada módulo nuevo suma la suya acá. */
export const routeDocs: RouteDoc[] = [
  ...authDocs,
  ...accountDocs,
  ...termsDocs,
  ...companyDocs,
  ...memberDocs,
  ...invitationDocs,
  ...vehicleDocs,
  ...destinationDocs,
  ...passengerDocs,
  ...familyDocs,
  ...addressDocs,
  ...routesDocs,
  ...tripDocs,
  ...trackingDocs,
  ...feeDocs,
  ...membershipDocs,
  ...messageDocs,
  ...quickMessageDocs,
  ...notificationDocs,
  ...placeDocs,
  ...changeLogDocs,
  ...adminDocs,
  ...healthDocs,
];

/** Router de /api/v1: una ruta base por recurso (doc 8). */
export function createApiRouter(services: Services, options: { docs: boolean; strictLimiter: RequestHandler }): Router {
  const router = Router();
  router.use('/auth', createAuthRouter(services, options.strictLimiter));
  router.use('/me', createAccountRouter(services));
  router.use('/terms', createTermsRouter(services));
  router.use('/companies', createCompanyRouter(services));
  router.use('/members', createMemberRouter(services));
  router.use('/invitations', createInvitationRouter(services, options.strictLimiter));
  router.use('/vehicles', createVehicleRouter(services));
  router.use('/destinations', createDestinationRouter(services));
  router.use('/passengers', createPassengerRouter(services));
  router.use('/families', createFamilyRouter(services));
  router.use('/addresses', createAddressRouter(services));
  router.use('/routes', createRouteRouter(services));
  router.use('/trips', createTripRouter(services));
  router.use('/tracking', createTrackingRouter(services));
  router.use('/fees', createFeeRouter(services));
  router.use('/membership', createMembershipRouter(services));
  router.use('/messages', createMessageRouter(services));
  router.use('/quick-messages', createQuickMessageRouter(services));
  router.use('/notifications', createNotificationRouter(services));
  router.use('/places', createPlaceRouter(services));
  router.use('/change-log', createChangeLogRouter(services));
  router.use('/admin', createAdminRouter(services));
  router.use('/health', createHealthRouter(services.health));
  if (options.docs) router.use('/docs', createDocsRouter(routeDocs));
  return router;
}
