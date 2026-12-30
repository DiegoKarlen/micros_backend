import { createPriceTierRepository, type PriceTierRepository } from './price-tier.repository';
import { createTermsRepository, type TermsRepository } from './terms.repository';
import { createMessageRepository, type MessageRepository } from './message.repository';
import { createQuickMessageRepository, type QuickMessageRepository } from './quick-message.repository';
import type { PrismaClient } from '../generated/prisma/client';
import { createAddressRepository, type AddressRepository } from './address.repository';
import { createChangeLogRepository, type ChangeLogRepository } from './change-log.repository';
import { createCompanyRepository, type CompanyRepository } from './company.repository';
import { createFamilyMemberRepository, type FamilyMemberRepository } from './family-member.repository';
import { createFamilyRepository, type FamilyRepository } from './family.repository';
import { createHealthRepository, type HealthRepository } from './health.repository';
import { createInvitationRepository, type InvitationRepository } from './invitation.repository';
import { createLoginAttemptRepository, type LoginAttemptRepository } from './login-attempt.repository';
import { createMemberRepository, type MemberRepository } from './member.repository';
import { createCompanyAccessRepository, type CompanyAccessRepository } from './company-access.repository';
import { createParameterRepository, type ParameterRepository } from './parameter.repository';
import { createPassengerRepository, type PassengerRepository } from './passenger.repository';
import { createPasswordResetRepository, type PasswordResetRepository } from './password-reset.repository';
import { createDeviceRepository, type DeviceRepository } from './device.repository';
import { createNotificationRepository, type NotificationRepository } from './notification.repository';
import {
  createNotificationPreferenceRepository,
  type NotificationPreferenceRepository,
} from './notification-preference.repository';
import { createDestinationRepository, type DestinationRepository } from './destination.repository';
import { createFeeRepository, type FeeRepository } from './fee.repository';
import { createMembershipRepository, type MembershipRepository } from './membership.repository';
import { createRouteRepository, type RouteRepository } from './route.repository';
import { createTripRepository, type TripRepository } from './trip.repository';
import { createLocationRepository, type LocationRepository } from './location.repository';
import { createRetentionRepository, type RetentionRepository } from './retention.repository';
import { createVehicleRepository, type VehicleRepository } from './vehicle.repository';
import { createSessionRepository, type SessionRepository } from './session.repository';
import { createWeeklyPlanRepository, type WeeklyPlanRepository } from './weekly-plan.repository';
import { createAbsenceRepository, type AbsenceRepository } from './absence.repository';
import { createAddressByDateRepository, type AddressByDateRepository } from './address-by-date.repository';
import { createTransactions, type Transactions } from './transaction';
import { createUserRepository, type UserRepository } from './user.repository';

/** Todos los repositories, armados con el cliente único de Prisma. */
export interface Repositories {
  health: HealthRepository;
  users: UserRepository;
  companyAccess: CompanyAccessRepository;
  sessions: SessionRepository;
  /** Franjas de precio de la plataforma (P-05). */
  priceTiers: PriceTierRepository;
  terms: TermsRepository;
  /** Mensajes y a quién les llegaron (N-10, N-19). */
  messages: MessageRepository;
  /** Frases del viaje (N-12). */
  quickMessages: QuickMessageRepository;
  /** Tokens de push (A-12). */
  devices: DeviceRepository;
  /** Qué avisos quiere cada persona (F-13). */
  notificationPreferences: NotificationPreferenceRepository;
  /** La bandeja de avisos y los intentos de push (F-12, N-09, N-14). */
  notifications: NotificationRepository;
  loginAttempts: LoginAttemptRepository;
  passwordResets: PasswordResetRepository;
  companies: CompanyRepository;
  members: MemberRepository;
  changeLog: ChangeLogRepository;
  parameters: ParameterRepository;
  invitations: InvitationRepository;
  passengers: PassengerRepository;
  familyMembers: FamilyMemberRepository;
  families: FamilyRepository;
  addresses: AddressRepository;
  weeklyPlans: WeeklyPlanRepository;
  absences: AbsenceRepository;
  addressesByDate: AddressByDateRepository;
  /** Borrado por antigüedad, de toda la base (RN-70): solo para la tarea de retención. */
  retention: RetentionRepository;
  /** Membresía: fin de la prueba y períodos (P-14, D-42). */
  membership: MembershipRepository;
  vehicles: VehicleRepository;
  destinations: DestinationRepository;
  fees: FeeRepository;
  routes: RouteRepository;
  /** Viajes y su foto del día (doc 8, módulo 12). */
  trips: TripRepository;
  /** Los puntos del GPS de cada viaje (V-12, H-01). */
  locations: LocationRepository;
  /** Para que un service junte varias escrituras en una transacción. */
  transactions: Transactions;
}

export function createRepositories(prisma: PrismaClient): Repositories {
  return {
    health: createHealthRepository(prisma),
    users: createUserRepository(prisma),
    companyAccess: createCompanyAccessRepository(prisma),
    sessions: createSessionRepository(prisma),
    priceTiers: createPriceTierRepository(prisma),
    terms: createTermsRepository(prisma),
    messages: createMessageRepository(prisma),
    quickMessages: createQuickMessageRepository(prisma),
    devices: createDeviceRepository(prisma),
    notificationPreferences: createNotificationPreferenceRepository(prisma),
    notifications: createNotificationRepository(prisma),
    loginAttempts: createLoginAttemptRepository(prisma),
    passwordResets: createPasswordResetRepository(prisma),
    companies: createCompanyRepository(prisma),
    members: createMemberRepository(prisma),
    changeLog: createChangeLogRepository(prisma),
    parameters: createParameterRepository(prisma),
    invitations: createInvitationRepository(prisma),
    passengers: createPassengerRepository(prisma),
    familyMembers: createFamilyMemberRepository(prisma),
    families: createFamilyRepository(prisma),
    addresses: createAddressRepository(prisma),
    weeklyPlans: createWeeklyPlanRepository(prisma),
    absences: createAbsenceRepository(prisma),
    addressesByDate: createAddressByDateRepository(prisma),
    retention: createRetentionRepository(prisma),
    membership: createMembershipRepository(prisma),
    vehicles: createVehicleRepository(prisma),
    destinations: createDestinationRepository(prisma),
    fees: createFeeRepository(prisma),
    routes: createRouteRepository(prisma),
    trips: createTripRepository(prisma),
    locations: createLocationRepository(prisma),
    transactions: createTransactions(prisma),
  };
}
