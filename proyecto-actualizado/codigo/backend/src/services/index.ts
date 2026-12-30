import type { Config } from '../config/env';
import type { Clock } from '../lib/clock';
import { createRealtime, type Realtime } from '../lib/realtime';
import type { Logger } from '../lib/logger';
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

/** Todos los services. Reciben los repositories; nunca el cliente de Prisma. */
export interface Services {
  health: HealthService;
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
  logger: Logger;
  clock: Clock;
  /** Los eventos en vivo por Socket.IO (doc 8, «Tiempo real»). Sin él, no se mandan. */
  realtime?: Realtime;
}

export function createServices(repositories: Repositories, serviceDeps: ServiceDeps): Services {
  const deps = { ...serviceDeps, realtime: serviceDeps.realtime ?? createRealtime() };
  const { users, companyAccess, loginAttempts, passwordResets } = repositories;
  const permissions = createPermissionService({ users, companyAccess });
  const changeLog = createChangeLogService({
    changeLog: repositories.changeLog,
    companies: repositories.companies,
    clock: deps.clock,
  });
  const parameters = createParameterService({ parameters: repositories.parameters, clock: deps.clock });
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
  const trips = createTripService({ ...shared, routeEditor, dayPlans });
  return {
    health: createHealthService(repositories.health),
    sessions,
    users: userService,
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
    membership: createMembershipService({
      membership: repositories.membership,
      transactions: repositories.transactions,
      changeLog,
      clock: deps.clock,
      logger: deps.logger,
    }),
    vehicles: createVehicleService({
      vehicles: repositories.vehicles,
      transactions: repositories.transactions,
      changeLog,
      clock: deps.clock,
    }),
    destinations: createDestinationService(shared),
    fees: createFeeService(shared),
    places: createPlaceService({ companies: repositories.companies, places: deps.places }),
    passengers: createPassengerService({ ...shared, invitationService: invitations }),
    weeklyPlans: createWeeklyPlanService({ ...shared, routeEditor }),
    families: createFamilyService(shared),
    addresses: createAddressService(shared),
    routes: createRouteService({ ...shared, routeEditor }),
    stops: createStopService({ ...shared, routeEditor }),
    routeAssignments: createRouteAssignmentService({ ...shared, routeEditor }),
    dayPlans,
    trips,
    exports: createExportService({ trips, companies: repositories.companies, clock: deps.clock }),
    marks: createMarkService(shared),
    locations: createLocationService(shared),
    absences: createAbsenceService({ ...shared, routeEditor }),
    tracking: createTrackingService({ ...shared, routeEditor, distances: deps.distances }),
  };
}
