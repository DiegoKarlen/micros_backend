import { createPriceTierService, type PriceTierService } from './price-tier.service';
import { createTermsService, type TermsService } from './terms.service';
import { createMessageService, type MessageService } from './message.service';
import { createQuickMessageService, type QuickMessageService } from './quick-message.service';
import type { Config } from '../config/env';
import type { Clock } from '../lib/clock';
import { createRealtime, type Realtime } from '../lib/realtime';
import type { Logger } from '../lib/logger';
import type { PushSender } from '../lib/push';
import { createNotificationService, type NotificationService } from './notification.service';
import { createPushService, type PushService } from './push.service';
import { createTripNotices } from './trip-notices';
import { createArrivingNotices } from './arriving-notices';
import type { Mailer } from '../lib/mailer';
import type { PlaceFinder } from '../lib/places';
import type { RouteDistances } from '../lib/route-distances';
import { createAccessTokens } from '../lib/tokens';
import type { Repositories } from '../repositories';
import { createAddressService, type AddressService } from './address.service';
import { createFamilyAccess } from './family-access';
import { createFamilyService, type FamilyService } from './family.service';
import { createPassengerService, type PassengerService } from './passenger.service';
import { createWeeklyPlanService, type WeeklyPlanService } from './weekly-plan.service';
import { createUserService, type UserService } from './user.service';
import { createAuthService, type AuthService } from './auth.service';
import { createChangeLogService, type ChangeLogService } from './change-log.service';
import { createCompanyService, type CompanyService } from './company.service';
import { createHealthService, type HealthService } from './health.service';
import { createInvitationService, type InvitationService } from './invitation.service';
import { createMemberService, type MemberService } from './member.service';
import { createParameterService, type ParameterService } from './parameter.service';
import { createPermissionService, type PermissionService } from './permission.service';
import { createDestinationService, type DestinationService } from './destination.service';
import { createFeeService, type FeeService } from './fee.service';
import { createMembershipService, type MembershipService } from './membership.service';
import { createPlaceService, type PlaceService } from './place.service';
import { createRetentionService, type RetentionService } from './retention.service';
import { createDayPlanService, type DayPlanService } from './day-plan.service';
import { createDelayedTripService, type DelayedTripService } from './delayed-trips.service';
import { createExportService, type ExportService } from './export.service';
import { createTripService, type TripService } from './trip.service';
import { createMarkService, type MarkService } from './mark.service';
import { createLiveTripService } from './live-trip.service';
import { createAbsenceService, type AbsenceService } from './absence.service';
import { createLocationService, type LocationService } from './location.service';
import { createTrackingService, type TrackingService } from './tracking.service';
import { createRouteAssignmentService, type RouteAssignmentService } from './route-assignment.service';
import { createRouteEditor } from './route-editor';
import { createRouteService, type RouteService } from './route.service';
import { createRouteStops } from './route-stops';
import { createStopService, type StopService } from './stop.service';
import { createVehicleService, type VehicleService } from './vehicle.service';
import { createSessionService, type SessionService } from './session.service';
import { createDeviceService, type DeviceService } from './device.service';
import {
  createNotificationPreferenceService,
  type NotificationPreferenceService,
} from './notification-preference.service';

/** Todos los services. Reciben los repositories; nunca el cliente de Prisma. */
export interface Services {
  /** Franjas de precio (P-05). */
  priceTiers: PriceTierService;
  terms: TermsService;
  /** Mensajes (N-10 a N-20). */
  messages: MessageService;
  /** Frases del viaje (N-12). */
  quickMessages: QuickMessageService;
  /** Tokens de push (A-12). */
  devices: DeviceService;
  /** Qué avisos quiere cada persona (F-13). */
  notificationPreferences: NotificationPreferenceService;
  /** Bandeja y envío de avisos (F-12, N-09). */
  notifications: NotificationService;
  health: HealthService;
  /** Los envíos de push (N-14). */
  push: PushService;
  sessions: SessionService;
  users: UserService;
  auth: AuthService;
  permissions: PermissionService;
  companies: CompanyService;
  members: MemberService;
  changeLog: ChangeLogService;
  parameters: ParameterService;
  invitations: InvitationService;
  retention: RetentionService;
  membership: MembershipService;
  vehicles: VehicleService;
  destinations: DestinationService;
  fees: FeeService;
  places: PlaceService;
  passengers: PassengerService;
  weeklyPlans: WeeklyPlanService;
  families: FamilyService;
  addresses: AddressService;
  routes: RouteService;
  stops: StopService;
  routeAssignments: RouteAssignmentService;
  dayPlans: DayPlanService;
  trips: TripService;
  delayedTrips: DelayedTripService;
  exports: ExportService;
  marks: MarkService;
  locations: LocationService;
  absences: AbsenceService;
  tracking: TrackingService;
}

export interface ServiceDeps {
  config: Pick<Config, 'JWT_SECRET' | 'PASSWORD_RESET_URL' | 'INVITATION_URL'>;
  mailer: Mailer;
  /** Dónde se buscan los lugares del mapa (R-14). */
  places: PlaceFinder;
  /** Cuánto hay entre las paradas, por las calles (R-06). */
  distances: RouteDistances;
  /** El servicio de push (N-09). Null mientras no se elija cuál: los avisos quedan solo en la bandeja. */
  push: PushSender | null;
  logger: Logger;
  clock: Clock;
  /** Los eventos en vivo por Socket.IO (doc 8, «Tiempo real»). Sin él, no se mandan. */
  realtime?: Realtime;
}

export function createServices(repositories: Repositories, serviceDeps: ServiceDeps): Services {
  const deps = { ...serviceDeps, realtime: serviceDeps.realtime ?? createRealtime() };
  const { users, companyAccess, loginAttempts, passwordResets } = repositories;
  const permissions = createPermissionService({ users, companyAccess, terms: repositories.terms });
  const changeLog = createChangeLogService({
    changeLog: repositories.changeLog,
    companies: repositories.companies,
    clock: deps.clock,
  });
  const parameters = createParameterService({ ...repositories, changeLog, clock: deps.clock });
  const sessions = createSessionService({
    sessions: repositories.sessions,
    users,
    realtime: deps.realtime,
    accessTokens: createAccessTokens(deps.config.JWT_SECRET),
    clock: deps.clock,
    activeCompany: permissions.resolveActiveCompany,
  });
  const userService = createUserService({
    users,
    companyAccess,
    sessions: repositories.sessions,
    realtime: deps.realtime,
    clock: deps.clock,
  });
  const invitations = createInvitationService({
    invitations: repositories.invitations,
    passengers: repositories.passengers,
    familyMembers: repositories.familyMembers,
    members: repositories.members,
    companies: repositories.companies,
    users,
    transactions: repositories.transactions,
    parameters,
    changeLog,
    sessions,
    userService,
    mailer: deps.mailer,
    logger: deps.logger,
    clock: deps.clock,
    invitationUrl: deps.config.INVITATION_URL,
  });
  const auth = createAuthService({
    users,
    invitations,
    transactions: repositories.transactions,
    companies: repositories.companies,
    companyAccess,
    loginAttempts,
    passwordResets,
    sessions,
    userService,
    mailer: deps.mailer,
    logger: deps.logger,
    realtime: deps.realtime,
    clock: deps.clock,
    passwordResetUrl: deps.config.PASSWORD_RESET_URL,
  });
  const companies = createCompanyService({
    companies: repositories.companies,
    members: repositories.members,
    users,
    transactions: repositories.transactions,
    parameters,
    changeLog,
    sessions,
    userService,
    clock: deps.clock,
    realtime: deps.realtime,
  });
  // Lo que comparten los services de pasajeros, familias, domicilios y recorridos.
  const shared = {
    ...repositories,
    familyAccess: createFamilyAccess(repositories),
    routeStops: createRouteStops({ ...repositories, distances: deps.distances, clock: deps.clock }),
    changeLog,
    live: createLiveTripService({ ...repositories, realtime: deps.realtime, logger: deps.logger }),
    clock: deps.clock,
  };
  const routeEditor = createRouteEditor(shared);
  const dayPlans = createDayPlanService({ ...shared, routeEditor, distances: deps.distances });
  const members = createMemberService({
    members: repositories.members,
    changeLog,
    realtime: deps.realtime,
    clock: deps.clock,
  });
  const push = createPushService({ ...repositories, sender: deps.push, logger: deps.logger, clock: deps.clock });
  const notifications = createNotificationService({
    ...repositories,
    push,
    realtime: deps.realtime,
    logger: deps.logger,
    clock: deps.clock,
  });
  const tripNotices = createTripNotices({ ...repositories, notifier: notifications });
  const membership = createMembershipService({
    membership: repositories.membership,
    companies: repositories.companies,
    messages: repositories.messages,
    transactions: repositories.transactions,
    changeLog,
    notifications,
    parameters,
    realtime: deps.realtime,
    notices: repositories.notifications,
    clock: deps.clock,
    logger: deps.logger,
  });
  const trips = createTripService({ ...shared, routeEditor, dayPlans, tripNotices });
  return {
    health: createHealthService(repositories.health),
    push,
    sessions,
    users: userService,
    priceTiers: createPriceTierService(repositories),
    terms: createTermsService({ ...repositories, changeLog, clock: deps.clock }),
    quickMessages: createQuickMessageService({ ...repositories, changeLog }),
    devices: createDeviceService({ devices: repositories.devices, clock: deps.clock }),
    notificationPreferences: createNotificationPreferenceService(repositories),
    notifications,
    auth,
    permissions,
    companies,
    members,
    changeLog,
    parameters,
    invitations,
    retention: createRetentionService({
      retention: repositories.retention,
      parameters,
      clock: deps.clock,
      logger: deps.logger,
    }),
    membership,
    vehicles: createVehicleService({
      vehicles: repositories.vehicles,
      transactions: repositories.transactions,
      changeLog,
      clock: deps.clock,
    }),
    destinations: createDestinationService(shared),
    fees: createFeeService({ ...shared, notifier: notifications }),
    places: createPlaceService({ companies: repositories.companies, places: deps.places }),
    passengers: createPassengerService({ ...shared, invitationService: invitations, membershipTiers: membership }),
    weeklyPlans: createWeeklyPlanService({ ...shared, routeEditor }),
    families: createFamilyService({ ...shared, membershipTiers: membership }),
    addresses: createAddressService(shared),
    routes: createRouteService({ ...shared, routeEditor }),
    stops: createStopService({ ...shared, routeEditor }),
    routeAssignments: createRouteAssignmentService({ ...shared, routeEditor }),
    dayPlans,
    trips,
    delayedTrips: createDelayedTripService({ ...shared, parameters, dayPlans, notifier: notifications }),
    exports: createExportService({ trips, companies: repositories.companies, clock: deps.clock }),
    marks: createMarkService({ ...shared, tripNotices }),
    locations: createLocationService({
      ...shared,
      arriving: createArrivingNotices({
        ...shared,
        parameters,
        notifier: notifications,
      }),
      logger: deps.logger,
    }),
    absences: createAbsenceService({ ...shared, routeEditor, notifications }),
    messages: createMessageService({ ...shared, routeEditor, notifications }),
    tracking: createTrackingService({ ...shared, routeEditor, distances: deps.distances }),
  };
}
