import type { MessageRecord, NewMessage } from '../../src/repositories/message.repository';
import type { DevicePlatform } from '../../src/repositories/device.repository';
import type { NotificationType } from '@micros/shared';
import type { FeePaymentRecord, FeeSettingsRecord } from '../../src/repositories/fee.repository';
import type { CompanyRole, CompanyStatus, InvitationRole, MemberRole, MemberStatus } from '@micros/shared';
import type { Repositories } from '../../src/repositories';
import type { AddressLocation, AddressRecord, PendingChangeRecord } from '../../src/repositories/address.repository';
import type { FamilyRecord } from '../../src/repositories/family.repository';
import type { RouteChanges, RouteRecord } from '../../src/repositories/route.repository';
import type { MarkRecord, NewMark, TripRecord } from '../../src/repositories/trip.repository';
import type { LocationRecord } from '../../src/repositories/location.repository';
import type { PassengerData, PassengerRecord } from '../../src/repositories/passenger.repository';
import type { NewWeeklyPlanEntry } from '../../src/repositories/weekly-plan.repository';
import type { AbsenceRecord, AbsenceRepository } from '../../src/repositories/absence.repository';
import type { AddressByDateRecord, AddressByDateRepository } from '../../src/repositories/address-by-date.repository';
import { assertCompanyScope, type CompanyScope } from '../../src/repositories/company-scope';
import type { NewPushDelivery, NotificationRecord } from '../../src/repositories/notification.repository';
import type { ChangeLogEntry } from '../../src/repositories/change-log.repository';
import type { NewMembershipPeriod } from '../../src/repositories/membership.repository';
import type { CompanyRecord } from '../../src/repositories/company.repository';
import type { InvitationRecord } from '../../src/repositories/invitation.repository';
import type { MemberRecord } from '../../src/repositories/member.repository';
import { OPEN_COMPANY_STATUSES } from '../../src/repositories/company-access.repository';
import type { PasswordResetRecord } from '../../src/repositories/password-reset.repository';
import type { SessionRecord } from '../../src/repositories/session.repository';
import type { Tx } from '../../src/repositories/transaction';
import type { UserRecord } from '../../src/repositories/user.repository';
import type { TermsVersionRecord } from '../../src/repositories/terms.repository';

interface StoredSession extends SessionRecord {
  tokenHash: string;
  createdAt: Date;
  deviceId: bigint | null;
}

interface StoredReset extends PasswordResetRecord {
  tokenHash: string;
  createdAt: Date;
}

interface StoredUser extends UserRecord {
  deletedEmail: string | null;
}

interface StoredMember {
  id: bigint;
  userId: bigint;
  companyId: bigint;
  role: MemberRole;
  status: MemberStatus;
  deactivatedAt: Date | null;
  createdAt: Date;
}

/** Un vínculo de familia (responsable o autorizado de un pasajero) con una empresa. */
interface StoredFamilyRole {
  id: bigint;
  userId: bigint;
  companyId: bigint;
  passengerId: bigint;
  role: 'GUARDIAN' | 'AUTHORIZED';
  active: boolean;
  invitedBy: bigint | null;
}

type StoredPassenger = Omit<PassengerRecord, 'destination'> & PassengerData & { companyId: bigint };

type StoredFamily = FamilyRecord & { companyId: bigint; feeDueDay?: number | null };

/** Un domicilio: llega a la empresa por su familia. */
interface StoredAddress extends Omit<AddressRecord, 'pendingChange'> {
  active: boolean;
  createdBy: bigint;
  resolvedBy?: bigint;
  resolvedAt?: Date;
}

interface StoredAddressChange extends AddressLocation {
  id: bigint;
  addressId: bigint;
  requestedBy: bigint;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  resolvedBy: bigint | null;
  resolvedAt: Date | null;
  createdAt: Date;
}

/** Un pasajero en un recorrido. */
interface StoredAssignment {
  id: bigint;
  routeId: bigint;
  passengerId: bigint;
  startDate: string | null;
  endDate: string | null;
  deactivatedAt: Date | null;
}

/** Una franja de precio (P-05). Fechas AAAA-MM-DD; null: sin tope o sin fin. */
const pickTier = ({ id, minPassengers, maxPassengers, priceUsd }: StoredPriceTier) => ({
  id,
  minPassengers,
  maxPassengers,
  priceUsd,
});

interface StoredPriceTier {
  id: bigint;
  minPassengers: number;
  maxPassengers: number | null;
  priceUsd: string;
  validFrom: string;
  validTo: string | null;
}

interface StoredInvitation {
  id: bigint;
  companyId: bigint;
  role: InvitationRole;
  passengerId: bigint | null;
  name: string;
  mobilePhone: string;
  email: string | null;
  tokenHash: string;
  invitedBy: bigint;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: bigint | null;
  canceledAt: Date | null;
  createdAt: Date;
}

interface StoredVehicle {
  id: bigint;
  companyId: bigint;
  licensePlate: string;
  seats: number;
  regularDriverId: bigint | null;
  active: boolean;
  createdAt: Date;
}

interface StoredDestination {
  id: bigint;
  companyId: bigint;
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
  active: boolean;
  createdAt: Date;
}

interface StoredRoute {
  id: bigint;
  companyId: bigint;
  name: string;
  direction: 'OUTBOUND' | 'RETURN';
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  driverId: bigint | null;
  vehicleId: bigint | null;
  pairedRouteId: bigint | null;
  wizardStep: number | null;
  weekdays: number[];
  departureTime: string;
  destinations: { destinationId: bigint; entryTime: string | null; departureTime: string | null; minutes: number }[];
  /** Tuvo viajes o mensajes: no se borra (RN-32). */
  used: boolean;
  createdAt: Date;
}

interface StoredStop {
  id: bigint;
  routeId: bigint;
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
  manual: boolean;
  sortOrder: number;
  minutesFromDeparture: number;
  active: boolean;
  /** Se usó en un viaje: en vez de borrarse, se desactiva. */
  used: boolean;
  passengers: { passengerId: bigint; addressId: bigint }[];
}

/** En memoria no hay cliente de transacción: cualquier valor sirve. */
const memoryTx = {} as Tx;

const byId = (a: { id: bigint }, b: { id: bigint }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Repositories en memoria para los tests unitarios: se comportan como los de Prisma
 * (mismas reglas de unicidad, filtros y empresa activa), sin base. Los de integración prueban los reales.
 */
export function memoryRepositories() {
  let nextId = 1n;
  const id = () => nextId++;
  const users: StoredUser[] = [];
  const sessions: StoredSession[] = [];
  const attempts: { email: string; ip: string; succeeded: boolean; createdAt: Date }[] = [];
  const resets: StoredReset[] = [];
  const devices: { id: bigint; userId: bigint; pushToken: string; platform: DevicePlatform; lastUsedAt: Date }[] = [];
  /** Bandeja de avisos e intentos de push (F-12, N-09, N-14). */
  const notifications: (NotificationRecord & { companyId: bigint })[] = [];
  const pushDeliveries: NewPushDelivery[] = [];
  /** El id de cada envío, aparte para que los tests comparen lo que se guardó. */
  const deliveryIds = new WeakMap<NewPushDelivery, bigint>();
  /** Cuándo salió el primer «Está llegando» de cada pasajero del viaje (N-02). */
  const arrivingNotified = new Map<bigint, Date>();
  /** Minutos de «llegando» y tipos de aviso apagados de cada persona (F-13). */
  const preferences = new Map<bigint, { arrivingNoticeMinutes: number; types: Map<NotificationType, boolean> }>();
  const companies: CompanyRecord[] = [];
  /** Las mensualidades de cada empresa (C-01): si está prendido y su configuración. */
  const feeSettings = new Map<bigint, { enabled: boolean; enabledOn: string | null; settings: FeeSettingsRecord }>();
  const members: StoredMember[] = [];
  const feePayments: (Omit<FeePaymentRecord, 'recordedBy'> & { recordedBy: bigint })[] = [];
  const familyRoles: StoredFamilyRole[] = [];
  const passengers: StoredPassenger[] = [];
  const families: StoredFamily[] = [];
  const addresses: StoredAddress[] = [];
  const addressChanges: StoredAddressChange[] = [];
  const weeklyPlans: { passengerId: bigint; entries: NewWeeklyPlanEntry[] }[] = [];
  const assignments: StoredAssignment[] = [];
  /** Cambios de domicilio por fecha (F-19), AAAA-MM-DD. */
  const addressesByDate: {
    id?: bigint;
    addressId: bigint;
    date: string;
    canceled: boolean;
    passengerId?: bigint;
    direction?: 'OUTBOUND' | 'RETURN';
    createdBy?: bigint;
    createdAt?: Date;
  }[] = [];
  /** Ausencias (F-11), de `from` a `to` inclusive. */
  const absences: {
    id?: bigint;
    passengerId: bigint;
    direction: 'OUTBOUND' | 'RETURN' | 'BOTH';
    from: string;
    to: string;
    source?: 'FAMILY' | 'COMPANY';
    createdBy?: bigint;
    createdAt?: Date;
    canceledAt?: Date | null;
  }[] = [];
  const invitations: StoredInvitation[] = [];
  const routes: StoredRoute[] = [];
  const stops: StoredStop[] = [];
  const vehicles: StoredVehicle[] = [];
  const destinations: StoredDestination[] = [];
  const trips: { companyId: bigint | null; driverId: bigint }[] = [];
  /** Los viajes con su foto (módulo 12). */
  const fullTrips: (TripRecord & { companyId: bigint; routeId: bigint })[] = [];
  /** Las marcas de los viajes (RN-42), con a qué viaje van. */
  const marks: (MarkRecord & NewMark & { tripId: bigint })[] = [];
  /** Los puntos del GPS (V-12), con a qué viaje van y cuándo llegaron. */
  const locations: (LocationRecord & { tripId: bigint; receivedAt: Date })[] = [];
  /** El histórico que borra la retención (RN-70): viajes (con lo que cuelga de ellos) y avisos. */
  const history: { trips: { id: bigint; startedAt: Date }[]; notifications: { id: bigint; createdAt: Date }[] } = {
    trips: [],
    notifications: [],
  };
  const changeLog: (ChangeLogEntry & { id: bigint; createdAt: Date })[] = [];
  const priceTiers: StoredPriceTier[] = [];
  const suspensions = new Map<bigint, { suspendedAt: Date | null; suspensionReason: 'MANUAL' | 'NONPAYMENT' | null }>();
  const termsVersions: (TermsVersionRecord & { publishedBy: bigint })[] = [];
  const consents: { userId: bigint; termsVersionId: bigint; acceptedAt: Date }[] = [];
  /** Sin `status`, el período no está pagado. */
  const periods: (NewMembershipPeriod & {
    id: bigint;
    companyId: bigint;
    status?: 'IN_PROGRESS' | 'UNPAID' | 'PAID';
  })[] = [];
  const membershipPayments: { periodId: bigint; paidOn: string; reference: string | null; recordedBy: bigint }[] = [];
  const parameters = new Map<string, string>([['trial_days', '30']]);
  const parameterUpdates = new Map<string, { userId: bigint; at: Date }>();
  /** Los mensajes, con a quién les llegó cada uno y cuándo lo leyó (N-19). */
  const messages: (Omit<NewMessage, 'recipientIds'> & {
    id: bigint;
    companyId: bigint;
    recipients: { userId: bigint; readAt: Date | null }[];
  })[] = [];
  /** Las mismas generales que deja la migración (N-12). */
  const quickMessages = ['Vamos con 10 minutos de demora', 'Hay mucho tránsito', 'Ya estamos llegando'].map(
    (text, index) => ({
      id: BigInt(index + 1),
      companyId: null as bigint | null,
      text,
      sortOrder: index + 1,
      active: true,
    }),
  );
  let databaseUp = true;

  const copy = (user: StoredUser): UserRecord => ({
    id: user.id,
    email: user.email,
    passwordHash: user.passwordHash,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    isSystemAdmin: user.isSystemAdmin,
    activeCompanyId: user.activeCompanyId,
    status: user.status,
  });
  const find = (userId: bigint) => users.find((user) => user.id === userId);
  const feePayment = ({ recordedBy, ...one }: (typeof feePayments)[number]): FeePaymentRecord => {
    const user = find(recordedBy)!;
    return { ...one, recordedBy: { id: user.id, firstName: user.firstName, lastName: user.lastName } };
  };
  const vehicleRecord = ({ companyId: _companyId, regularDriverId, ...row }: StoredVehicle) => {
    const driver = regularDriverId === null ? undefined : find(regularDriverId);
    return {
      ...row,
      regularDriver: driver ? { id: driver.id, firstName: driver.firstName, lastName: driver.lastName } : null,
    };
  };
  const plateTaken = (companyId: bigint, licensePlate: string, exceptId?: bigint) =>
    vehicles.some((row) => row.companyId === companyId && row.licensePlate === licensePlate && row.id !== exceptId);
  const destinationRecord = ({ companyId: _companyId, ...row }: StoredDestination) => ({ ...row });
  /** Saca del array los que cumplen y dice cuántos (como deleteMany). */
  const removeWhere = <T>(rows: T[], matches: (row: T) => boolean) => {
    const before = rows.length;
    rows.splice(0, rows.length, ...rows.filter((row) => !matches(row)));
    return before - rows.length;
  };
  const findCompany = (companyId: bigint) => companies.find((company) => company.id === companyId);

  const memberRecord = (member: StoredMember): MemberRecord => {
    const user = find(member.userId)!;
    return {
      ...member,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
      userStatus: user.status,
    };
  };

  /** Sus vínculos de familia vigentes: quitado, o con el pasajero dado de baja, no cuenta. */
  const activeFamily = (userId: bigint, companyId: bigint) =>
    familyRoles.filter(
      (f) =>
        f.userId === userId &&
        f.companyId === companyId &&
        f.active &&
        passengers.find((p) => p.id === f.passengerId)!.deactivatedAt === null,
    );

  const passengerRecord = ({ companyId: _companyId, destinationId, ...row }: StoredPassenger): PassengerRecord => ({
    ...row,
    destination: { id: destinationId, name: destinations.find((d) => d.id === destinationId)?.name ?? 'Colegio' },
  });
  const scopedPassenger = (scope: { companyId: bigint }, passengerId: bigint) =>
    passengers.find((p) => p.id === passengerId && p.companyId === scope.companyId);

  const scopedAddress = (scope: { companyId: bigint }, addressId: bigint) =>
    addresses.find(
      (a) =>
        a.id === addressId &&
        a.active &&
        families.some((family) => family.id === a.familyId && family.companyId === scope.companyId),
    );
  const pointOf = ({ addressLine, lat, lng }: AddressLocation) => ({ addressLine, lat, lng });
  const addressRecord = (row: StoredAddress): AddressRecord => {
    const change = addressChanges.filter((c) => c.addressId === row.id && c.status === 'PENDING').at(-1);
    return {
      id: row.id,
      familyId: row.familyId,
      shortName: row.shortName,
      ...pointOf(row),
      status: row.status,
      pendingChange: change ? { id: change.id, ...pointOf(change) } : null,
      createdAt: row.createdAt,
    };
  };
  const pendingChanges = (scope: { companyId: bigint }) =>
    addressChanges.filter((c) => c.status === 'PENDING' && scopedAddress(scope, c.addressId));
  const changeRecord = (change: StoredAddressChange): PendingChangeRecord => {
    const address = addresses.find((a) => a.id === change.addressId)!;
    const family = families.find((f) => f.id === address.familyId)!;
    return {
      id: change.id,
      requested: pointOf(change),
      requestedBy: person(change.requestedBy),
      family: { id: family.id, name: family.name },
      address: addressRecord(address),
      createdAt: change.createdAt,
    };
  };

  const scopedRoute = (scope: { companyId: bigint }, routeId: bigint) =>
    routes.find((route) => route.id === routeId && route.companyId === scope.companyId);
  /** Una copia, para que el service no cambie lo guardado sin pasar por el repository. */
  const tripRecord = ({ companyId: _companyId, routeId: _routeId, ...trip }: (typeof fullTrips)[number]): TripRecord =>
    structuredClone(trip);
  const ownTrip = (scope: { companyId: bigint }, tripId: bigint) =>
    fullTrips.find((trip) => trip.companyId === scope.companyId && trip.id === tripId)!;
  const setStatuses = (
    trip: TripRecord,
    statuses: { id: bigint; status: TripRecord['passengers'][number]['status'] }[],
  ) => {
    for (const { id: passengerId, status } of statuses)
      trip.passengers.find((one) => one.id === passengerId)!.status = status;
  };
  const ownRoute = (scope: { companyId: bigint }, routeId: bigint) => {
    const route = scopedRoute(scope, routeId);
    if (!route) throw new Error('route not in company');
    return route;
  };
  const ownStop = (scope: { companyId: bigint }, stopId: bigint) => {
    const stop = stops.find((one) => one.id === stopId && scopedRoute(scope, one.routeId));
    if (!stop) throw new Error('stop not in company');
    return stop;
  };
  const passengerPerson = (passengerId: bigint) => {
    const { id: personId, firstName, lastName } = passengers.find((p) => p.id === passengerId)!;
    return { id: personId, firstName, lastName };
  };
  const routeRecord = (route: StoredRoute): RouteRecord => {
    const vehicle = vehicles.find((one) => one.id === route.vehicleId);
    return {
      id: route.id,
      name: route.name,
      direction: route.direction,
      weekdays: route.weekdays,
      departureTime: route.departureTime,
      status: route.status,
      wizardStep: route.wizardStep,
      pairedRouteId: route.pairedRouteId,
      vehicle: vehicle ? { id: vehicle.id, licensePlate: vehicle.licensePlate, seats: vehicle.seats } : null,
      driver: route.driverId === null ? null : person(route.driverId),
      destinations: route.destinations.map(({ destinationId, entryTime, departureTime, minutes }) => {
        const { name, addressLine, lat, lng } = destinations.find((one) => one.id === destinationId)!;
        return {
          id: destinationId,
          name,
          addressLine,
          lat,
          lng,
          entryTime,
          departureTime,
          minutesFromDeparture: minutes,
        };
      }),
      stops: stops
        .filter((stop) => stop.routeId === route.id && stop.active)
        .sort((a, b) => a.sortOrder - b.sortOrder || byId(a, b))
        .map((stop) => ({
          id: stop.id,
          name: stop.name,
          addressLine: stop.addressLine,
          lat: stop.lat,
          lng: stop.lng,
          manual: stop.manual,
          minutesFromDeparture: stop.minutesFromDeparture,
          passengers: stop.passengers.map((link) => ({
            ...passengerPerson(link.passengerId),
            addressId: link.addressId,
          })),
        })),
      assignments: assignments
        .filter((one) => one.routeId === route.id && one.deactivatedAt === null)
        .map(({ id: assignmentId, passengerId, startDate, endDate }) => ({
          id: assignmentId,
          passenger: passengerPerson(passengerId),
          startDate,
          endDate,
        })),
      createdAt: route.createdAt,
    };
  };

  /** Roles activos del usuario en la empresa, sin mirar el estado de la empresa. */
  const rolesIn = (userId: bigint, companyId: bigint): CompanyRole[] => [
    ...new Set<CompanyRole>([
      ...members
        .filter((m) => m.userId === userId && m.companyId === companyId && m.status === 'ACTIVE')
        .map((m) => m.role),
      ...activeFamily(userId, companyId).map((f) => f.role),
    ]),
  ];

  const activeAdmins = (companyId: bigint) =>
    members.filter(
      (m) =>
        m.companyId === companyId && m.role === 'ADMIN' && m.status === 'ACTIVE' && find(m.userId)?.status === 'ACTIVE',
    );

  /**
   * Como una transacción de la base: si `work` tira un error, lo escrito se deshace. Los objetos
   * que ya existían vuelven a sus valores (sin cambiar de identidad), los nuevos se sacan y los borrados vuelven.
   */
  async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    const stores: object[][] = [
      users,
      companies,
      members,
      familyRoles,
      passengers,
      families,
      addresses,
      addressChanges,
      weeklyPlans,
      assignments,
      invitations,
      routes,
      stops,
      vehicles,
      destinations,
      changeLog,
      periods,
    ];
    const saved = stores.map((store) => store.map((item) => ({ item, values: { ...item } })));
    try {
      return await work(memoryTx);
    } catch (error) {
      stores.forEach((store, index) => {
        store.splice(0, store.length, ...saved[index]!.map(({ item, values }) => Object.assign(item, values)));
      });
      throw error;
    }
  }

  const person = (userId: bigint) => {
    const user = find(userId)!;
    return { id: user.id, firstName: user.firstName, lastName: user.lastName };
  };
  const invitationRecord = (invitation: StoredInvitation): InvitationRecord => {
    const rest: Partial<StoredInvitation> = { ...invitation };
    delete rest.tokenHash;
    const passenger = passengers.find((p) => p.id === invitation.passengerId);
    return {
      ...(rest as Omit<StoredInvitation, 'tokenHash'>),
      passenger: passenger ? { id: passenger.id, firstName: passenger.firstName, lastName: passenger.lastName } : null,
      inviter: person(invitation.invitedBy),
    };
  };
  const statusMatches = (invitation: StoredInvitation, status: string | undefined, now: Date) => {
    if (!status) return true;
    if (status === 'ACCEPTED') return invitation.usedAt !== null;
    if (status === 'CANCELED') return invitation.usedAt === null && invitation.canceledAt !== null;
    const open = invitation.usedAt === null && invitation.canceledAt === null;
    return status === 'EXPIRED' ? open && invitation.expiresAt <= now : open && invitation.expiresAt > now;
  };
  const scopedInvitation = (scope: { companyId: bigint }, invitationId: bigint) =>
    invitations.find((i) => i.id === invitationId && i.companyId === scope.companyId);

  const personOf = (userId: bigint) => {
    const user = users.find((one) => one.id === userId)!;
    return { id: user.id, firstName: user.firstName, lastName: user.lastName };
  };
  const messageRecord = ({
    companyId: _company,
    authorId,
    recipients,
    ...message
  }: (typeof messages)[number]): MessageRecord => ({
    ...message,
    author: personOf(authorId),
    recipients: [...recipients]
      .sort((a, b) => Number(a.userId - b.userId))
      .map(({ userId, readAt }) => ({ user: personOf(userId), readAt })),
  });

  const termsOf = ({ id: termsId, type, version, url, publishedAt }: TermsVersionRecord): TermsVersionRecord => ({
    id: termsId,
    type,
    version,
    url,
    publishedAt,
  });

  const repositories: Repositories = {
    health: { isDatabaseUp: async () => databaseUp },

    terms: {
      async current() {
        const newest = [...termsVersions].sort(
          (a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || Number(b.id - a.id),
        );
        return (['TERMS', 'PRIVACY', 'CONSENT'] as const).flatMap((type) => {
          const found = newest.find((one) => one.type === type);
          return found ? [termsOf(found)] : [];
        });
      },
      async list() {
        return [...termsVersions]
          .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || Number(b.id - a.id))
          .map((one) => {
            const { firstName, lastName } = users.find((user) => user.id === one.publishedBy)!;
            return {
              ...termsOf(one),
              publishedBy: { id: one.publishedBy, firstName, lastName },
              acceptances: consents.filter((consent) => consent.termsVersionId === one.id).length,
            };
          });
      },
      async currentConsent() {
        return (await repositories.terms.current()).find((one) => one.type === 'CONSENT')?.id ?? null;
      },
      async findById(termsId) {
        const found = termsVersions.find((one) => one.id === termsId);
        return found ? termsOf(found) : null;
      },
      async create(version) {
        const row = { ...version, id: id() };
        termsVersions.push(row);
        return termsOf(row);
      },
      async acceptedBy(userId, ids) {
        return consents
          .filter((one) => one.userId === userId && ids.includes(one.termsVersionId))
          .map((one) => one.termsVersionId);
      },
      async accept(userId, termsVersionId, acceptedAt) {
        if (!consents.some((one) => one.userId === userId && one.termsVersionId === termsVersionId)) {
          consents.push({ userId, termsVersionId, acceptedAt });
        }
      },
      async acceptances(termsVersionId) {
        return consents
          .filter((one) => one.termsVersionId === termsVersionId)
          .sort((a, b) => b.acceptedAt.getTime() - a.acceptedAt.getTime())
          .map(({ userId, acceptedAt }) => {
            const { firstName, lastName, email } = users.find((user) => user.id === userId)!;
            return { user: { id: userId, firstName, lastName, email }, acceptedAt };
          });
      },
      async isFamily(userId) {
        return familyRoles.some(
          (one) =>
            one.userId === userId &&
            one.active &&
            passengers.find((passenger) => passenger.id === one.passengerId)?.deactivatedAt === null,
        );
      },
    },

    priceTiers: {
      async list() {
        return [...priceTiers]
          .sort(
            (a, b) =>
              a.minPassengers - b.minPassengers || b.validFrom.localeCompare(a.validFrom) || Number(b.id - a.id),
          )
          .map((tier) => ({ ...tier }));
      },
      async findById(tierId) {
        const tier = priceTiers.find((one) => one.id === tierId);
        return tier ? { ...tier } : null;
      },
      async create(tier) {
        const crossing = priceTiers.some(
          (one) =>
            (tier.maxPassengers === null || one.minPassengers <= tier.maxPassengers) &&
            (one.maxPassengers === null || one.maxPassengers >= tier.minPassengers) &&
            (one.validTo === null || one.validTo >= tier.validFrom),
        );
        if (crossing) return 'OVERLAP';
        const row = { ...tier, id: id(), validTo: null };
        priceTiers.push(row);
        return { ...row };
      },
      async close(tierId, validTo) {
        const tier = priceTiers.find((one) => one.id === tierId)!;
        if (tier.validTo !== null) return 'CLOSED';
        tier.validTo = validTo;
        return { ...tier };
      },
    },

    messages: {
      async families(scope, { routeId, destinationId, passengerId, guardiansOnly }, today) {
        const reaches = (passenger: StoredPassenger) =>
          passenger.companyId === scope.companyId &&
          passenger.deactivatedAt === null &&
          (passengerId === undefined || passenger.id === passengerId) &&
          (routeId === undefined ||
            assignments.some(
              (one) =>
                one.routeId === routeId &&
                one.passengerId === passenger.id &&
                one.deactivatedAt === null &&
                (one.startDate === null || one.startDate <= today) &&
                (one.endDate === null || one.endDate >= today),
            )) &&
          (destinationId === undefined ||
            passenger.destinationId === destinationId ||
            weeklyPlans.some(
              (plan) =>
                plan.passengerId === passenger.id &&
                plan.entries.some((entry) => entry.destinationId === destinationId),
            ));
        const ids = new Set(passengers.filter(reaches).map((one) => one.id));
        const userIds = familyRoles
          .filter(
            (one) =>
              one.active &&
              ids.has(one.passengerId) &&
              (!guardiansOnly || one.role === 'GUARDIAN') &&
              users.find((user) => user.id === one.userId)!.status === 'ACTIVE',
          )
          .map((one) => one.userId);
        return [...new Set(userIds)].sort((a, b) => Number(a - b));
      },
      async admins(scope) {
        return members
          .filter(
            (one) =>
              one.companyId === scope.companyId &&
              one.role === 'ADMIN' &&
              one.status === 'ACTIVE' &&
              users.find((user) => user.id === one.userId)!.status === 'ACTIVE',
          )
          .map((one) => one.userId)
          .sort((a, b) => Number(a - b));
      },
      async create(scope, { recipientIds, ...message }) {
        const row = {
          ...message,
          id: BigInt(messages.length + 1),
          companyId: scope.companyId,
          recipients: recipientIds.map((userId) => ({ userId, readAt: null })),
        };
        messages.push(row);
        return messageRecord(row);
      },
      async list(scope, userId, { before, limit }) {
        return messages
          .filter(
            (one) =>
              one.companyId === scope.companyId &&
              (one.authorId === userId || one.recipients.some((recipient) => recipient.userId === userId)) &&
              (before === undefined || one.id < before),
          )
          .sort((a, b) => Number(b.id - a.id))
          .slice(0, limit)
          .map(messageRecord);
      },
      async find(scope, id) {
        const found = messages.find((one) => one.id === id && one.companyId === scope.companyId);
        return found ? messageRecord(found) : null;
      },
      async replies(scope, id) {
        return messages.filter((one) => one.replyToId === id && one.companyId === scope.companyId).map(messageRecord);
      },
      async markRead(scope, id, userId, now) {
        const recipient = messages
          .find((one) => one.id === id && one.companyId === scope.companyId)
          ?.recipients.find((one) => one.userId === userId);
        if (!recipient) return false;
        recipient.readAt ??= now;
        return true;
      },
    },

    quickMessages: {
      async list(scope) {
        const own = (companyId: bigint | null) =>
          quickMessages
            .filter((one) => one.active && one.companyId === companyId)
            .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id - b.id));
        return [...own(null), ...own(scope.companyId)].map(({ id, companyId, text, sortOrder }) => ({
          id,
          companyId,
          text,
          sortOrder,
        }));
      },
      async find(scope, id) {
        const found = quickMessages.find((one) => one.id === id && one.active && one.companyId === scope.companyId);
        return found
          ? { id: found.id, companyId: found.companyId, text: found.text, sortOrder: found.sortOrder }
          : null;
      },
      async create(scope, text) {
        const sortOrder =
          Math.max(0, ...quickMessages.filter((one) => one.companyId === scope.companyId).map((one) => one.sortOrder)) +
          1;
        const row = { id: BigInt(quickMessages.length + 1), companyId: scope.companyId, text, sortOrder, active: true };
        quickMessages.push(row);
        return { id: row.id, companyId: row.companyId, text, sortOrder };
      },
      async update(scope, id, changes) {
        const row = quickMessages.find((one) => one.id === id && one.companyId === scope.companyId)!;
        Object.assign(row, changes);
        return { id: row.id, companyId: row.companyId, text: row.text, sortOrder: row.sortOrder };
      },
      async deactivate(scope, id) {
        const row = quickMessages.find((one) => one.id === id && one.companyId === scope.companyId);
        if (row) row.active = false;
      },
    },

    devices: {
      async register(userId, tokenFamily, { pushToken, platform }, now) {
        let device = devices.find((one) => one.pushToken === pushToken);
        if (device) Object.assign(device, { userId, platform, lastUsedAt: now });
        else devices.push((device = { id: id(), userId, pushToken, platform, lastUsedAt: now }));
        const own = sessions.filter((one) => one.userId === userId && one.tokenFamily === tokenFamily);
        const stale = new Set(own.map((one) => one.deviceId).filter((one) => one !== null && one !== device.id));
        for (const session of own) session.deviceId = device.id;
        for (let i = devices.length - 1; i >= 0; i--) {
          if (devices[i]!.userId === userId && stale.has(devices[i]!.id)) devices.splice(i, 1);
        }
      },
      async remove(userId, pushToken) {
        const index = devices.findIndex((one) => one.userId === userId && one.pushToken === pushToken);
        if (index >= 0) devices.splice(index, 1);
      },
      async listForUsers(userIds) {
        return devices
          .filter((one) => userIds.includes(one.userId))
          .map(({ id, userId, pushToken }) => ({ id, userId, pushToken }));
      },
      async removeByIds(ids) {
        for (let i = devices.length - 1; i >= 0; i--) if (ids.includes(devices[i]!.id)) devices.splice(i, 1);
      },
    },

    notifications: {
      async create(scope, rows) {
        assertCompanyScope(scope);
        const created = rows.map((row) => ({
          ...row,
          id: id(),
          companyId: scope.companyId,
          readAt: null,
          withdrawnAt: null,
        }));
        notifications.push(...created);
        return created.map(({ companyId: _companyId, ...row }) => ({ ...row }));
      },
      async list(scope, userId, { before, limit }) {
        return notifications
          .filter(
            (one) =>
              one.companyId === scope.companyId && one.userId === userId && (before === undefined || one.id < before),
          )
          .sort((a, b) => (a.id < b.id ? 1 : -1))
          .slice(0, limit)
          .map(({ companyId: _companyId, ...row }) => ({ ...row }));
      },
      async unreadCount(scope, userId) {
        return notifications.filter(
          (one) => one.companyId === scope.companyId && one.userId === userId && !one.readAt && !one.withdrawnAt,
        ).length;
      },
      async markRead(scope, userId, notificationId, now) {
        const found = notifications.find(
          (one) => one.companyId === scope.companyId && one.userId === userId && one.id === notificationId,
        );
        if (!found) return false;
        found.readAt ??= now;
        return true;
      },
      async markAllRead(scope, userId, now) {
        for (const one of notifications) {
          if (one.companyId === scope.companyId && one.userId === userId) one.readAt ??= now;
        }
      },
      async withdraw(scope, { tripId, passengerId, types }, now) {
        const withdrawn: { id: bigint; userId: bigint }[] = [];
        for (const one of notifications) {
          const about = one.companyId === scope.companyId && one.tripId === tripId && one.passengerId === passengerId;
          if (about && types.includes(one.type) && !one.withdrawnAt) {
            one.withdrawnAt = now;
            withdrawn.push({ id: one.id, userId: one.userId });
          }
        }
        return withdrawn;
      },
      async sentTo(scope, tripId, type) {
        return notifications
          .filter((one) => one.companyId === scope.companyId && one.tripId === tripId && one.type === type)
          .map(({ userId, passengerId }) => ({ userId, passengerId }));
      },
      async sentSince(scope, type, userIds, since) {
        const got = notifications.filter(
          (one) =>
            one.companyId === scope.companyId &&
            one.type === type &&
            userIds.includes(one.userId) &&
            one.createdAt >= since,
        );
        return [...new Set(got.map((one) => one.userId))];
      },
      async sentForRoute(scope, type, routeId, date) {
        return notifications.some(
          (one) =>
            one.companyId === scope.companyId &&
            one.type === type &&
            one.data?.routeId === routeId.toString() &&
            one.data?.date === date,
        );
      },
      async sentWith(scope, type, data) {
        return notifications.some(
          (one) =>
            one.companyId === scope.companyId &&
            one.type === type &&
            Object.entries(data).every(([key, value]) => one.data?.[key] === value),
        );
      },
      async recordDeliveries(rows) {
        for (const row of rows) {
          const copy = { ...row };
          deliveryIds.set(copy, id());
          pushDeliveries.push(copy);
        }
      },
      async deliveries({ status, page, pageSize }) {
        // Como en MySQL: sin su celular o su aviso, el envío se borró con ellos (en cascada).
        const found = pushDeliveries
          .map((row) => ({
            row: { ...row, id: deliveryIds.get(row) ?? 0n },
            device: devices.find((one) => one.id === row.deviceId),
            notification: notifications.find((one) => one.id === row.notificationId),
          }))
          .filter(
            ({ row, device, notification }) =>
              device && notification && (status === undefined || row.status === status),
          )
          .sort((a, b) => Number(b.row.id - a.row.id));
        const rows = found.slice((page - 1) * pageSize, page * pageSize).map(({ row, device, notification }) => {
          const user = users.find((one) => one.id === notification!.userId)!;
          return {
            id: row.id,
            status: row.status,
            error: row.error,
            createdAt: row.createdAt,
            platform: device!.platform,
            company: { id: notification!.companyId, name: findCompany(notification!.companyId)!.name },
            user: { id: user.id, firstName: user.firstName, lastName: user.lastName },
            notification: { id: notification!.id, type: notification!.type, title: notification!.title },
          };
        });
        return { rows, total: found.length };
      },
    },

    notificationPreferences: {
      async find(userId) {
        const saved = preferences.get(userId);
        return {
          arrivingNoticeMinutes: saved?.arrivingNoticeMinutes ?? 5,
          disabled: [...(saved?.types ?? [])]
            .filter(([, active]) => !active)
            .map(([type]) => type)
            .sort(),
        };
      },
      async arrivingMinutes(userIds) {
        return new Map(userIds.map((userId) => [userId, preferences.get(userId)?.arrivingNoticeMinutes ?? 5]));
      },
      async disabledFor(userIds, type) {
        return userIds.filter((userId) => preferences.get(userId)?.types.get(type) === false);
      },
      async save(userId, { arrivingNoticeMinutes, types }) {
        const saved = preferences.get(userId) ?? { arrivingNoticeMinutes: 5, types: new Map() };
        if (arrivingNoticeMinutes !== undefined) saved.arrivingNoticeMinutes = arrivingNoticeMinutes;
        for (const [type, active] of Object.entries(types)) saved.types.set(type as NotificationType, active);
        preferences.set(userId, saved);
      },
    },

    fees: {
      async enabledCompanies() {
        return companies
          .filter((one) => feeSettings.get(one.id)?.enabled === true && ['TRIAL', 'ACTIVE'].includes(one.status))
          .map((one) => ({ companyId: one.id, timeZone: one.timeZone }));
      },
      async settings(scope) {
        const saved = feeSettings.get(scope.companyId);
        return {
          enabled: saved?.enabled ?? false,
          enabledOn: saved?.enabledOn ?? null,
          settings: saved ? { ...saved.settings } : null,
        };
      },
      async saveSettings(scope, { enabled, enabledOn, settings }) {
        feeSettings.set(scope.companyId, { enabled, enabledOn, settings: { ...settings } });
      },
      async familyFee(scope, familyId) {
        const family = families.find((f) => f.id === familyId && f.companyId === scope.companyId);
        if (!family) return null;
        return {
          id: family.id,
          name: family.name,
          feeDueDay: family.feeDueDay ?? null,
          passengers: passengers
            .filter((p) => p.familyId === familyId)
            .sort((a, b) => a.firstName.localeCompare(b.firstName) || Number(a.id - b.id))
            .map(({ id, firstName, lastName, activatedAt, deactivatedAt }) => ({
              id,
              firstName,
              lastName,
              activatedAt,
              deactivatedAt,
            })),
          payments: feePayments
            .filter((one) => one.familyId === familyId)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || Number(b.id - a.id))
            .map(feePayment),
        };
      },
      async familyFees(scope, { routeId, driverId }) {
        const reaches = (passengerId: bigint) =>
          (routeId === undefined && driverId === undefined) ||
          assignments.some((one) => {
            const route = routes.find((r) => r.id === one.routeId)!;
            return (
              one.passengerId === passengerId &&
              one.deactivatedAt === null &&
              (routeId === undefined || route.id === routeId) &&
              (driverId === undefined || route.driverId === driverId)
            );
          });
        const listed = families
          .filter((family) => family.companyId === scope.companyId)
          .filter((family) =>
            passengers.some(
              (p) => p.familyId === family.id && p.activatedAt !== null && p.deactivatedAt === null && reaches(p.id),
            ),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id));
        const all = await Promise.all(listed.map((family) => this.familyFee(scope, family.id)));
        return all.map((one) => ({ ...one!, payments: one!.payments.filter((p) => p.undoneAt === null) }));
      },
      async lockFamily() {},
      async setDueDay(scope, familyId, dueDay) {
        const family = families.find((f) => f.id === familyId && f.companyId === scope.companyId);
        if (family) family.feeDueDay = dueDay;
      },
      async createPayment(scope, payment) {
        if (!families.some((f) => f.id === payment.familyId && f.companyId === scope.companyId)) {
          throw new Error('family of another company');
        }
        const stored = { id: id(), ...payment, undoneAt: null };
        feePayments.push(stored);
        return feePayment(stored);
      },
      async findPayment(scope, paymentId) {
        const found = feePayments.find((one) => one.id === paymentId);
        const own = found && families.some((f) => f.id === found.familyId && f.companyId === scope.companyId);
        return own ? feePayment(found) : null;
      },
      async undoPayment(scope, paymentId, now) {
        const found = feePayments.find((one) => one.id === paymentId);
        const own = found && families.some((f) => f.id === found.familyId && f.companyId === scope.companyId);
        if (!own || found.undoneAt) return false;
        found.undoneAt = now;
        return true;
      },
    },

    users: {
      async findById(userId) {
        const user = find(userId);
        return user ? copy(user) : null;
      },
      async findByEmail(email) {
        const user = users.find((candidate) => candidate.email === email && candidate.status === 'ACTIVE');
        return user ? copy(user) : null;
      },
      async create(data) {
        if (users.some((user) => user.email === data.email)) return null;
        const user: StoredUser = {
          id: id(),
          ...data,
          isSystemAdmin: false,
          activeCompanyId: null,
          status: 'ACTIVE',
          deletedEmail: null,
        };
        users.push(user);
        return copy(user);
      },
      async updateProfile(userId, data) {
        const user = find(userId)!;
        Object.assign(user, data);
        return copy(user);
      },
      async setPasswordHash(userId, passwordHash) {
        find(userId)!.passwordHash = passwordHash;
      },
      async setActiveCompany(userId, companyId) {
        find(userId)!.activeCompanyId = companyId;
      },
      async softDelete(userId, now) {
        const user = find(userId)!;
        Object.assign(user, {
          status: 'DELETED',
          deletedEmail: user.email,
          email: null,
          passwordHash: null,
          activeCompanyId: null,
        });
        for (const session of sessions) if (session.userId === userId) session.revokedAt ??= now;
        for (const member of members) {
          if (member.userId === userId && member.status === 'ACTIVE') {
            Object.assign(member, { status: 'INACTIVE', deactivatedAt: now });
          }
        }
        for (const family of familyRoles) if (family.userId === userId) family.active = false;
      },
    },

    companyAccess: {
      async listCompanies(userId) {
        return companies
          .map((company) => ({
            id: company.id,
            name: company.name,
            status: company.status,
            roles: rolesIn(userId, company.id),
            timeZone: company.timeZone,
          }))
          .filter((company) => company.roles.length > 0)
          .sort((a, b) => a.name.localeCompare(b.name));
      },
      async companiesWhereOnlyAdmin(userId) {
        return members
          .filter((m) => m.userId === userId && m.role === 'ADMIN' && m.status === 'ACTIVE')
          .filter((m) => activeAdmins(m.companyId).every((other) => other.userId === userId))
          .map((m) => m.companyId);
      },
      hasTripInProgress: async (userId) =>
        trips.some((trip) => trip.driverId === userId) ||
        fullTrips.some((trip) => trip.status === 'IN_PROGRESS' && trip.driver.id === userId),
      async accessibleCompanyIds(userId) {
        return companies
          .filter((company) => OPEN_COMPANY_STATUSES.includes(company.status))
          .filter((company) => rolesIn(userId, company.id).length > 0)
          .sort(byId)
          .map((company) => company.id);
      },
      async accessIn(userId, companyId) {
        // Como Prisma: findUnique sin id falla.
        if (companyId === null || companyId === undefined) throw new Error('accessIn needs a company id');
        const company = findCompany(companyId);
        if (!company) return null;
        const roles = rolesIn(userId, companyId);
        const drivingTrip =
          company.status === 'SUSPENDED' &&
          roles.includes('DRIVER') &&
          fullTrips.some(
            (one) => one.companyId === companyId && one.driver.id === userId && one.status === 'IN_PROGRESS',
          );
        return { companyStatus: company.status, roles, drivingTrip };
      },
    },

    sessions: {
      async create(data, now) {
        sessions.push({ id: id(), ...data, revokedAt: null, createdAt: now, deviceId: null });
      },
      async findByTokenHash(tokenHash) {
        const session = sessions.find((candidate) => candidate.tokenHash === tokenHash);
        return session ? { ...session } : null;
      },
      async closeRotated(sessionId, now) {
        const session = sessions.find((candidate) => candidate.id === sessionId && !candidate.revokedAt);
        if (!session) return false;
        session.revokedAt = now;
        return true;
      },
      async wasRotated(session) {
        return sessions.some(
          (candidate) =>
            candidate.tokenFamily === session.tokenFamily &&
            candidate.id > session.id &&
            session.revokedAt !== null &&
            candidate.createdAt >= session.revokedAt,
        );
      },
      async isActive(userId, tokenFamily, now) {
        return sessions.some(
          (session) =>
            session.userId === userId &&
            session.tokenFamily === tokenFamily &&
            !session.revokedAt &&
            session.expiresAt > now,
        );
      },
      async revokeFamily(userId, tokenFamily, now) {
        for (const session of sessions) {
          if (session.userId !== userId || session.tokenFamily !== tokenFamily) continue;
          session.revokedAt ??= now;
          if (session.deviceId !== null) {
            // Solo si sigue siendo suyo: otra cuenta pudo registrar el mismo token después.
            const index = devices.findIndex((device) => device.id === session.deviceId && device.userId === userId);
            if (index >= 0) devices.splice(index, 1);
          }
        }
      },
      async closeOpen(userId, tokenFamily, now) {
        for (const session of sessions) {
          if (session.userId === userId && session.tokenFamily === tokenFamily) session.revokedAt ??= now;
        }
      },
      async revokeAll(userId, now, exceptFamily) {
        for (const session of sessions) {
          if (session.userId === userId && session.tokenFamily !== exceptFamily) session.revokedAt ??= now;
        }
      },
    },

    loginAttempts: {
      async record(data, now) {
        attempts.push({ ...data, createdAt: now });
      },
      async failuresByEmail(email, since, limit) {
        const lastSuccess = attempts
          .filter((attempt) => attempt.email === email && attempt.succeeded && attempt.createdAt >= since)
          .at(-1)?.createdAt;
        return attempts
          .filter(
            (attempt) =>
              attempt.email === email &&
              !attempt.succeeded &&
              (lastSuccess ? attempt.createdAt > lastSuccess : attempt.createdAt >= since),
          )
          .map((attempt) => attempt.createdAt)
          .reverse()
          .slice(0, limit);
      },
      async failuresByIp(ip, since, limit) {
        return attempts
          .filter((attempt) => attempt.ip === ip && !attempt.succeeded && attempt.createdAt >= since)
          .map((attempt) => attempt.createdAt)
          .reverse()
          .slice(0, limit);
      },
    },

    passwordResets: {
      async create(data, now) {
        resets.push({ id: id(), ...data, usedAt: null, createdAt: now });
      },
      async findByTokenHash(tokenHash) {
        const reset = resets.find((candidate) => candidate.tokenHash === tokenHash);
        return reset ? { ...reset } : null;
      },
      countSince: async (userId, since) =>
        resets.filter((reset) => reset.userId === userId && reset.createdAt >= since).length,
      async consume(record, passwordHash, now) {
        const reset = resets.find((candidate) => candidate.id === record.id);
        if (!reset || reset.usedAt) return false;
        for (const other of resets) if (other.userId === record.userId) other.usedAt ??= now;
        find(record.userId)!.passwordHash = passwordHash;
        for (const session of sessions) if (session.userId === record.userId) session.revokedAt ??= now;
        return true;
      },
    },

    companies: {
      async create(data, now) {
        const company: CompanyRecord = { id: id(), ...data, taxId: null, createdAt: now };
        companies.push(company);
        return { ...company };
      },
      async findById(companyId) {
        const company = findCompany(companyId);
        return company ? { ...company } : null;
      },
      async findCurrent(scope) {
        const company = findCompany(scope.companyId);
        return company ? { ...company } : null;
      },
      async updateCurrent(scope, changes) {
        const company = findCompany(scope.companyId)!;
        Object.assign(company, changes);
        return { ...company };
      },
      async lockStatus(companyId) {
        const company = findCompany(companyId);
        if (!company) return null;
        const { suspendedAt = null, suspensionReason = null } = suspensions.get(companyId) ?? {};
        const { status, trialEndsOn, timeZone } = company;
        return { status, suspendedAt, suspensionReason, trialEndsOn, timeZone };
      },
      async setStatus(companyId, { status, ...suspension }) {
        findCompany(companyId)!.status = status;
        suspensions.set(companyId, suspension);
      },
      async userIds(companyId) {
        const ids = [
          ...members.filter((one) => one.companyId === companyId && one.status === 'ACTIVE'),
          ...familyRoles.filter(
            (one) =>
              one.companyId === companyId &&
              one.active &&
              passengers.find((passenger) => passenger.id === one.passengerId)!.deactivatedAt === null,
          ),
        ].map((one) => one.userId);
        return [...new Set(ids)].sort((a, b) => Number(a - b));
      },
      async overviews({ id: companyId, status }) {
        return companies
          .filter(
            (one) =>
              (companyId === undefined || one.id === companyId) && (status === undefined || one.status === status),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id))
          .map((company) => ({
            company: { ...company },
            activePassengers: passengers.filter(
              (one) => one.companyId === company.id && one.activatedAt && one.status !== 'INACTIVE',
            ).length,
            drivers: members.filter(
              (one) =>
                one.companyId === company.id &&
                one.role === 'DRIVER' &&
                one.status === 'ACTIVE' &&
                users.find((user) => user.id === one.userId)!.status === 'ACTIVE',
            ).length,
            suspensionReason: suspensions.get(company.id)?.suspensionReason ?? null,
            oldestUnpaidDueOn:
              periods
                .filter((one) => one.companyId === company.id && one.status !== 'PAID')
                .map((one) => one.dueOn)
                .sort()[0] ?? null,
          }));
      },
    },

    members: {
      async list(scope, { role, status, page, pageSize }) {
        const all = members
          .filter(
            (m) => m.companyId === scope.companyId && (!role || m.role === role) && (!status || m.status === status),
          )
          .map(memberRecord)
          .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || byId(a, b));
        return { data: all.slice((page - 1) * pageSize, page * pageSize), total: all.length };
      },
      async findById(scope, memberId) {
        const member = members.find((m) => m.id === memberId && m.companyId === scope.companyId);
        return member ? memberRecord(member) : null;
      },
      async routesOf(scope, userId) {
        return routes
          .filter((route) => route.companyId === scope.companyId && route.driverId === userId)
          .map(({ id: routeId, name, direction, status }) => ({ id: routeId, name, direction, status }))
          .sort((a, b) => a.name.localeCompare(b.name));
      },
      async routesOfDrivers(scope, userIds) {
        const byDriver = new Map<
          bigint,
          { id: bigint; name: string; direction: 'OUTBOUND' | 'RETURN'; status: 'DRAFT' | 'ACTIVE' | 'INACTIVE' }[]
        >();
        routes
          .filter(
            (route) =>
              route.companyId === scope.companyId && route.driverId !== null && userIds.includes(route.driverId),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id))
          .forEach(({ id: routeId, name, direction, status, driverId }) =>
            byDriver.set(driverId!, [...(byDriver.get(driverId!) ?? []), { id: routeId, name, direction, status }]),
          );
        return byDriver;
      },
      hasTripInProgress: async (scope, userId) =>
        trips.some((trip) => trip.companyId === scope.companyId && trip.driverId === userId) ||
        fullTrips.some(
          (trip) => trip.companyId === scope.companyId && trip.status === 'IN_PROGRESS' && trip.driver.id === userId,
        ),
      withCompanyLock: (_scope, work) => transaction(work),
      countOtherActiveAdmins: async (scope, exceptId) =>
        activeAdmins(scope.companyId).filter((m) => m.id !== exceptId).length,
      async applyChanges(scope, memberId, changes) {
        const member = members.find((m) => m.id === memberId && m.companyId === scope.companyId)!;
        const role = changes.role ?? member.role;
        const taken = members.some(
          (m) => m !== member && m.userId === member.userId && m.companyId === scope.companyId && m.role === role,
        );
        if (taken) return 'ROLE_TAKEN';
        Object.assign(member, changes);
        return memberRecord(member);
      },
      async unassignDriver(scope, userId) {
        const routeIds: bigint[] = [];
        const vehicleIds: bigint[] = [];
        for (const route of routes) {
          if (route.companyId === scope.companyId && route.driverId === userId) {
            route.driverId = null;
            routeIds.push(route.id);
          }
        }
        for (const vehicle of vehicles) {
          if (vehicle.companyId === scope.companyId && vehicle.regularDriverId === userId) {
            vehicle.regularDriverId = null;
            vehicleIds.push(vehicle.id);
          }
        }
        return { routeIds, vehicleIds };
      },
      async activateRole(scope, userId, role, now) {
        let member = members.find((m) => m.userId === userId && m.companyId === scope.companyId && m.role === role);
        const previousStatus = member?.status ?? null;
        if (member) Object.assign(member, { status: 'ACTIVE', deactivatedAt: null });
        else {
          member = {
            id: id(),
            userId,
            companyId: scope.companyId,
            role,
            status: 'ACTIVE',
            deactivatedAt: null,
            createdAt: now,
          };
          members.push(member);
        }
        return { member: memberRecord(member), previousStatus };
      },
    },

    changeLog: {
      async record(entry, now) {
        changeLog.push({ ...entry, id: id(), createdAt: now });
      },
      async list(scope, { entity, entityId, passengerId, from, to, page, pageSize }) {
        // Como MySQL: el JSON guarda los BigInt como texto.
        const json = (value: Record<string, unknown> | null | undefined) =>
          value
            ? (JSON.parse(
                JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item)),
              ) as Record<string, unknown>)
            : null;
        // Como el FK de la base: el pasajero de la fila existe, aunque esté dado de baja.
        const passengerNameOf = (passengerId: bigint | null | undefined) => {
          if (passengerId === null || passengerId === undefined) return null;
          const passenger = passengers.find((item) => item.id === passengerId)!;
          return { firstName: passenger.firstName, lastName: passenger.lastName };
        };
        const rows = changeLog
          .filter(
            (row) =>
              row.companyId === scope.companyId &&
              (entity === undefined || row.entity === entity) &&
              (entityId === undefined || row.entityId === entityId) &&
              (passengerId === undefined || row.passengerId === passengerId) &&
              (from === undefined || row.createdAt >= from) &&
              (to === undefined || row.createdAt < to),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || Number(b.id - a.id));
        return {
          total: rows.length,
          data: rows.slice((page - 1) * pageSize, page * pageSize).map((row) => {
            const user = row.userId === null ? undefined : find(row.userId)!;
            return {
              id: row.id,
              createdAt: row.createdAt,
              user: user
                ? { id: user.id, firstName: user.firstName, lastName: user.lastName, isSystemAdmin: user.isSystemAdmin }
                : null,
              entity: row.entity,
              entityId: row.entityId,
              passengerId: row.passengerId ?? null,
              passenger: passengerNameOf(row.passengerId),
              action: row.action,
              before: json(row.before),
              after: json(row.after),
            };
          }),
        };
      },
      async namesOf(scope, { familyIds, memberIds }) {
        const inCompany = <T extends { id: bigint; companyId: bigint }>(rows: T[], ids: bigint[]) =>
          rows.filter((row) => row.companyId === scope.companyId && ids.includes(row.id));
        return {
          families: new Map(inCompany(families, familyIds).map((family) => [family.id, family.name])),
          members: new Map(
            inCompany(members, memberIds).map((member) => {
              const user = find(member.userId)!;
              return [member.id, `${user.firstName} ${user.lastName}`];
            }),
          ),
        };
      },
    },

    parameters: {
      getValue: async (key) => parameters.get(key) ?? null,
      async list() {
        return [...parameters].map(([key, value]) => {
          const by = parameterUpdates.get(key);
          const user = by && users.find((one) => one.id === by.userId)!;
          return {
            key,
            value,
            updatedAt: by?.at ?? new Date('2026-12-01T12:00:00Z'),
            updatedBy: user ? { id: user.id, firstName: user.firstName, lastName: user.lastName } : null,
          };
        });
      },
      async save({ key, value, updatedBy, updatedAt }) {
        const before = parameters.get(key) ?? null;
        parameters.set(key, value);
        parameterUpdates.set(key, { userId: updatedBy, at: updatedAt });
        return before;
      },
    },

    transactions: { run: (work) => transaction(work) },

    vehicles: {
      async list(scope, { active, page, pageSize }) {
        const rows = vehicles
          .filter((row) => row.companyId === scope.companyId && (active === undefined || row.active === active))
          .sort((a, b) => a.licensePlate.localeCompare(b.licensePlate) || Number(a.id - b.id));
        return { data: rows.slice((page - 1) * pageSize, page * pageSize).map(vehicleRecord), total: rows.length };
      },
      async findById(scope, vehicleId) {
        const row = vehicles.find((item) => item.id === vehicleId && item.companyId === scope.companyId);
        return row ? vehicleRecord(row) : null;
      },
      async create(scope, data, now) {
        if (plateTaken(scope.companyId, data.licensePlate)) return 'PLATE_TAKEN';
        const row: StoredVehicle = { id: id(), companyId: scope.companyId, ...data, active: true, createdAt: now };
        vehicles.push(row);
        return vehicleRecord(row);
      },
      async update(scope, vehicleId, changes) {
        const row = vehicles.find((item) => item.id === vehicleId && item.companyId === scope.companyId)!;
        if (changes.licensePlate !== undefined && plateTaken(scope.companyId, changes.licensePlate, vehicleId)) {
          return 'PLATE_TAKEN';
        }
        Object.assign(row, changes);
        return vehicleRecord(row);
      },
      isActiveDriver: async (scope, userId) =>
        members.some(
          (member) =>
            member.companyId === scope.companyId &&
            member.userId === userId &&
            member.role === 'DRIVER' &&
            member.status === 'ACTIVE' &&
            find(userId)?.status === 'ACTIVE',
        ),
    },
    destinations: {
      async list(scope, { search, active, page, pageSize }) {
        // Como la colación de MySQL: sin mayúsculas ni tildes.
        const plain = (text: string) =>
          text
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .toLowerCase();
        const rows = destinations
          .filter(
            (row) =>
              row.companyId === scope.companyId &&
              (active === undefined || row.active === active) &&
              (!search || plain(row.name).includes(plain(search))),
          )
          .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id));
        return { data: rows.slice((page - 1) * pageSize, page * pageSize).map(destinationRecord), total: rows.length };
      },
      async findById(scope, destinationId) {
        const row = destinations.find((item) => item.id === destinationId && item.companyId === scope.companyId);
        return row ? destinationRecord(row) : null;
      },
      async create(scope, data, now) {
        const row: StoredDestination = { id: id(), companyId: scope.companyId, ...data, active: true, createdAt: now };
        destinations.push(row);
        return destinationRecord(row);
      },
      async update(scope, destinationId, changes) {
        const row = destinations.find((item) => item.id === destinationId && item.companyId === scope.companyId)!;
        Object.assign(row, changes);
        return destinationRecord(row);
      },
    },
    membership: {
      billedCompanies: async () =>
        companies
          .filter((company) => periods.some((one) => one.companyId === company.id))
          .map((company) => ({ id: company.id, timeZone: company.timeZone, billingDay: company.billingDay })),
      async billing(scope) {
        const own = periods
          .filter((one) => one.companyId === scope.companyId)
          .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
        const latest = own.at(-1);
        if (!latest) return null;
        const unpaid = own.find((one) => one.status !== 'PAID');
        return {
          latest: {
            id: latest.id,
            startsOn: latest.startsOn,
            endsOn: latest.endsOn,
            dueOn: latest.dueOn,
            amountUsd: latest.amountUsd,
            status: latest.status ?? 'IN_PROGRESS',
          },
          oldestUnpaidDueOn: unpaid?.dueOn ?? null,
        };
      },
      async closeEnded(scope, today) {
        const ended = periods.filter(
          (one) =>
            one.companyId === scope.companyId && (one.status ?? 'IN_PROGRESS') === 'IN_PROGRESS' && one.endsOn < today,
        );
        for (const one of ended) one.status = 'UNPAID';
        return ended.length;
      },
      async activeSince(scope) {
        const row = changeLog
          .filter(
            (one) =>
              one.companyId === scope.companyId &&
              one.entity === 'company' &&
              one.entityId === scope.companyId &&
              (one.after as { status?: string } | null)?.status === 'ACTIVE',
          )
          .at(-1);
        return row?.createdAt ?? null;
      },
      findTrialsEndingBy: async (lastDay) =>
        companies
          .filter(
            (company) => company.status === 'TRIAL' && company.trialEndsOn !== null && company.trialEndsOn <= lastDay,
          )
          .map((company) => ({
            id: company.id,
            timeZone: company.timeZone,
            trialEndsOn: company.trialEndsOn!,
            billingDay: company.billingDay,
          })),
      async endTrial(scope) {
        const company = companies.find((row) => row.id === scope.companyId && row.status === 'TRIAL');
        if (company) company.status = 'ACTIVE';
        return company !== undefined;
      },
      countActivePassengers: async (scope) =>
        passengers.filter((p) => p.companyId === scope.companyId && p.activatedAt && p.status !== 'INACTIVE').length,
      async findPriceTier(count, on) {
        const tier = priceTiers.find(
          (row) =>
            row.minPassengers <= count &&
            (row.maxPassengers === null || row.maxPassengers >= count) &&
            row.validFrom <= on &&
            (row.validTo === null || row.validTo >= on),
        );
        return tier ? pickTier(tier) : null;
      },
      async findLowestPriceTier(on) {
        const tier = priceTiers
          .filter((row) => row.validFrom <= on && (row.validTo === null || row.validTo >= on))
          .sort((a, b) => a.minPassengers - b.minPassengers || Number(a.id - b.id))[0];
        return tier ? pickTier(tier) : null;
      },
      async lockCurrentPeriod(scope, today) {
        const found = periods.find(
          (one) => one.companyId === scope.companyId && one.startsOn <= today && one.endsOn >= today,
        );
        if (!found) return null;
        const tier = priceTiers.find((row) => row.id === found.priceTierId)!;
        return {
          id: found.id,
          status: found.status ?? 'IN_PROGRESS',
          peakPassengers: found.peakPassengers,
          priceTierId: found.priceTierId,
          maxPassengers: tier.maxPassengers,
        };
      },
      async raisePeriod(periodId, change) {
        Object.assign(
          periods.find((one) => one.id === periodId)!,
          change,
        );
      },
      async months({ companyId, startsFrom, startsTo, status }) {
        const nameOf = (one: { companyId: bigint }) => findCompany(one.companyId)!.name;
        return periods
          .filter(
            (one) =>
              (companyId === undefined || one.companyId === companyId) &&
              (status === undefined || (one.status ?? 'IN_PROGRESS') === status) &&
              (startsFrom === undefined || one.startsOn >= startsFrom) &&
              (startsTo === undefined || one.startsOn <= startsTo),
          )
          .sort(
            (a, b) => b.startsOn.localeCompare(a.startsOn) || nameOf(a).localeCompare(nameOf(b)) || Number(a.id - b.id),
          )
          .map((one) => {
            const tier = priceTiers.find((row) => row.id === one.priceTierId)!;
            const payment = membershipPayments.filter((row) => row.periodId === one.id).at(-1);
            const by = payment && users.find((user) => user.id === payment.recordedBy)!;
            return {
              id: one.id,
              company: { id: one.companyId, name: nameOf(one) },
              startsOn: one.startsOn,
              endsOn: one.endsOn,
              dueOn: one.dueOn,
              peakPassengers: one.peakPassengers,
              priceTier: { id: tier.id, minPassengers: tier.minPassengers, maxPassengers: tier.maxPassengers },
              amountUsd: one.amountUsd,
              status: one.status ?? 'IN_PROGRESS',
              payment:
                payment && by
                  ? {
                      method: 'MANUAL' as const,
                      paidOn: payment.paidOn,
                      reference: payment.reference,
                      recordedBy: { id: by.id, firstName: by.firstName, lastName: by.lastName },
                    }
                  : null,
            };
          });
      },
      async findMonth(monthId) {
        return (await repositories.membership.months({})).find((one) => one.id === monthId) ?? null;
      },
      async recordPayment(monthId, payment) {
        const found = periods.find((one) => one.id === monthId)!;
        if (found.status === 'PAID') return false;
        found.status = 'PAID';
        membershipPayments.push({ periodId: monthId, ...payment });
        return true;
      },
      async owes(companyId, today) {
        return periods.some((one) => one.companyId === companyId && one.status !== 'PAID' && one.dueOn <= today);
      },
      async createPeriod(scope, period) {
        if (periods.some((row) => row.companyId === scope.companyId && row.startsOn === period.startsOn)) return;
        periods.push({ ...period, id: id(), companyId: scope.companyId });
      },
    },
    retention: {
      deleteTripsStartedBefore: async (before) => removeWhere(history.trips, (trip) => trip.startedAt < before),
      deleteNotificationsCreatedBefore: async (before) =>
        removeWhere(history.notifications, (notification) => notification.createdAt < before),
      deleteSessionsExpiredBefore: async (now) => removeWhere(sessions, (session) => session.expiresAt <= now),
      deletePasswordResetsExpiredBefore: async (now) => removeWhere(resets, (reset) => reset.expiresAt <= now),
      deleteLoginAttemptsBefore: async (before) => removeWhere(attempts, (attempt) => attempt.createdAt < before),
    },

    invitations: {
      async create(scope, data, now) {
        const invitation: StoredInvitation = {
          id: id(),
          companyId: scope.companyId,
          ...data,
          usedAt: null,
          usedBy: null,
          canceledAt: null,
          createdAt: now,
        };
        invitations.push(invitation);
        return invitationRecord(invitation);
      },
      async findOpenForFamily(scope, familyId) {
        const open = invitations.filter(
          (i) =>
            i.companyId === scope.companyId &&
            i.role === 'GUARDIAN' &&
            !i.usedAt &&
            !i.canceledAt &&
            passengers.find((p) => p.id === i.passengerId)!.familyId === familyId,
        );
        return open.length > 0 ? invitationRecord(open.at(-1)!) : null;
      },
      async list(scope, { status, invitedBy, passengerId, page, pageSize }, now) {
        const all = invitations
          .filter(
            (i) =>
              i.companyId === scope.companyId &&
              statusMatches(i, status, now) &&
              (invitedBy === undefined || i.invitedBy === invitedBy) &&
              (passengerId === undefined || i.passengerId === passengerId),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || byId(b, a));
        return { data: all.slice((page - 1) * pageSize, page * pageSize).map(invitationRecord), total: all.length };
      },
      async findById(scope, invitationId) {
        const invitation = scopedInvitation(scope, invitationId);
        return invitation ? invitationRecord(invitation) : null;
      },
      async findByTokenHash(tokenHash) {
        const invitation = invitations.find((i) => i.tokenHash === tokenHash);
        if (!invitation) return null;
        const company = findCompany(invitation.companyId)!;
        return { ...invitationRecord(invitation), company: { name: company.name, status: company.status } };
      },
      async renew(scope, invitationId, tokenHash, expiresAt) {
        const invitation = scopedInvitation(scope, invitationId)!;
        Object.assign(invitation, { tokenHash, expiresAt });
        return invitationRecord(invitation);
      },
      async cancel(scope, invitationId, now) {
        const invitation = scopedInvitation(scope, invitationId)!;
        invitation.canceledAt = now;
        return invitationRecord(invitation);
      },
      async markUsed(invitationId, userId, now) {
        const invitation = invitations.find((i) => i.id === invitationId)!;
        if (invitation.usedAt || invitation.canceledAt || invitation.expiresAt <= now) return false;
        Object.assign(invitation, { usedAt: now, usedBy: userId });
        return true;
      },
    },

    passengers: {
      async findById(scope, passengerId) {
        const passenger = scopedPassenger(scope, passengerId);
        return passenger ? passengerRecord(passenger) : null;
      },
      async list(scope, { status, destinationId, routeId, ids, page, pageSize }) {
        const rows = passengers
          .filter(
            (p) =>
              p.companyId === scope.companyId &&
              (status === undefined || p.status === status) &&
              (destinationId === undefined || p.destinationId === destinationId) &&
              (routeId === undefined ||
                assignments.some((a) => a.passengerId === p.id && a.routeId === routeId && !a.deactivatedAt)) &&
              (ids === undefined || ids.includes(p.id)),
          )
          .sort(
            (a, b) =>
              a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || Number(a.id - b.id),
          );
        return { data: rows.slice((page - 1) * pageSize, page * pageSize).map(passengerRecord), total: rows.length };
      },
      listByFamily: async (scope, familyId) =>
        passengers.filter((p) => p.companyId === scope.companyId && p.familyId === familyId).map(passengerRecord),
      create: async (scope, data, now) => passengerRecord(addPassenger(scope.companyId, { ...data, createdAt: now })),
      async update(scope, passengerId, changes) {
        const { documentNumber } = changes;
        const taken = passengers.some(
          (p) => p.companyId === scope.companyId && p.id !== passengerId && p.documentNumber === documentNumber,
        );
        if (documentNumber && taken) return 'DOCUMENT_TAKEN';
        return passengerRecord(Object.assign(scopedPassenger(scope, passengerId)!, changes));
      },
    },

    families: {
      async findById(scope, familyId) {
        const family = families.find((f) => f.id === familyId && f.companyId === scope.companyId);
        return family ? { id: family.id, name: family.name } : null;
      },
      async create(scope, name) {
        const family = { id: id(), companyId: scope.companyId, name };
        families.push(family);
        return { id: family.id, name };
      },
      isAssigned: async (scope, familyId, today) =>
        assignments.some((a) => {
          const passenger = scopedPassenger(scope, a.passengerId);
          return (
            passenger?.familyId === familyId && a.deactivatedAt === null && (a.endDate === null || a.endDate >= today)
          );
        }),
    },

    addresses: {
      listByFamily: async (scope, familyId) =>
        addresses.filter((a) => a.familyId === familyId && scopedAddress(scope, a.id)).map(addressRecord),
      async findById(scope, addressId) {
        const address = scopedAddress(scope, addressId);
        return address ? addressRecord(address) : null;
      },
      async create(_scope, familyId, data, now) {
        const address: StoredAddress = { id: id(), familyId, ...data, active: true, createdAt: now };
        addresses.push(address);
        return addressRecord(address);
      },
      update: async (scope, addressId, changes) =>
        addressRecord(Object.assign(scopedAddress(scope, addressId)!, changes)),
      isInUse: async (_scope, addressId, today) =>
        weeklyPlans.some((plan) => plan.entries.some((entry) => entry.addressId === addressId)) ||
        stops.some((stop) => stop.passengers.some((link) => link.addressId === addressId)) ||
        addressesByDate.some((day) => day.addressId === addressId && !day.canceled && day.date >= today),
      async requestChange(_scope, addressId, location, requestedBy, now) {
        addressChanges.push({
          id: id(),
          addressId,
          ...location,
          requestedBy,
          status: 'PENDING',
          resolvedBy: null,
          resolvedAt: null,
          createdAt: now,
        });
      },
      async listPendingChanges(scope, { page, pageSize }) {
        const rows = pendingChanges(scope);
        return { data: rows.slice((page - 1) * pageSize, page * pageSize).map(changeRecord), total: rows.length };
      },
      async findPendingChange(scope, changeId) {
        const change = pendingChanges(scope).find((c) => c.id === changeId);
        return change ? changeRecord(change) : null;
      },
      async resolveChange(scope, changeId, result) {
        const change = pendingChanges(scope).find((c) => c.id === changeId);
        if (change) Object.assign(change, result);
        return change !== undefined;
      },
    },

    trips: {
      async attendanceOf(scope, passengerId, from, to) {
        return fullTrips
          .filter((trip) => trip.companyId === scope.companyId && trip.date >= from && trip.date <= to)
          .flatMap((trip) =>
            trip.passengers
              .filter((one) => one.passenger.id === passengerId)
              .map((one) => ({
                id: trip.id,
                route: trip.route,
                date: trip.date,
                direction: trip.direction,
                status: trip.status,
                startedAt: trip.startedAt,
                passengerStatus: one.status,
              })),
          )
          .sort(
            (a, b) =>
              a.date.localeCompare(b.date) || a.startedAt.getTime() - b.startedAt.getTime() || Number(a.id - b.id),
          );
      },
      async list(scope, filters) {
        const rows = fullTrips
          .filter(
            (trip) =>
              trip.companyId === scope.companyId &&
              (!filters.from || trip.date >= filters.from) &&
              (!filters.to || trip.date <= filters.to) &&
              (!filters.routeId || trip.routeId === filters.routeId) &&
              (!filters.driverId || trip.driver.id === filters.driverId) &&
              (!filters.status || trip.status === filters.status) &&
              (!filters.destinationId || trip.stops.some((stop) => stop.destinationId === filters.destinationId)),
          )
          .sort(
            (a, b) =>
              b.date.localeCompare(a.date) || b.startedAt.getTime() - a.startedAt.getTime() || Number(b.id - a.id),
          );
        const start = (filters.page - 1) * filters.pageSize;
        return {
          rows: rows.slice(start, start + filters.pageSize).map((trip) => ({
            id: trip.id,
            route: trip.route,
            date: trip.date,
            direction: trip.direction,
            status: trip.status,
            startedAt: trip.startedAt,
            finishedAt: trip.finishedAt,
            driver: trip.driver,
            vehicle: { id: trip.vehicle.id, licensePlate: trip.vehicle.licensePlate },
            statuses: trip.passengers.map((one) => one.status),
          })),
          total: rows.length,
        };
      },
      async findById(scope, tripId) {
        const trip = fullTrips.find((one) => one.companyId === scope.companyId && one.id === tripId);
        return trip ? tripRecord(trip) : null;
      },
      findForPassenger: async (scope, passengerId, date) =>
        fullTrips
          .filter(
            (trip) =>
              trip.companyId === scope.companyId &&
              trip.date === date &&
              trip.passengers.some((one) => one.passenger.id === passengerId),
          )
          .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || Number(b.id - a.id))
          .map(tripRecord),
      async findByClientId(scope, clientId) {
        const trip = fullTrips.find((one) => one.companyId === scope.companyId && one.clientId === clientId);
        return trip ? tripRecord(trip) : null;
      },
      async inProgress(scope, routeIds) {
        return new Map(
          fullTrips
            .filter((trip) => trip.companyId === scope.companyId && trip.status === 'IN_PROGRESS')
            .filter((trip) => routeIds.includes(trip.routeId))
            .map((trip) => [trip.routeId, trip.id]),
        );
      },
      async create(scope, trip) {
        if (fullTrips.some((one) => one.clientId === trip.clientId)) return 'TAKEN';
        if (fullTrips.some((one) => one.routeId === trip.routeId && one.status === 'IN_PROGRESS')) return 'TAKEN';
        const route = ownRoute(scope, trip.routeId);
        const driver = find(trip.driverId)!;
        const vehicle = vehicles.find((one) => one.id === trip.vehicleId)!;
        const stopsOfTrip = trip.stops.map((stop) => ({ ...stop, id: id(), arrivedAt: null, departedAt: null }));
        const tripId = id();
        fullTrips.push({
          id: tripId,
          companyId: scope.companyId,
          routeId: trip.routeId,
          route: { id: route.id, name: route.name },
          date: trip.date,
          direction: trip.direction,
          status: 'IN_PROGRESS',
          clientId: trip.clientId,
          startedAt: trip.startedAt,
          finishedAt: null,
          cancellationReason: null,
          driver: { id: driver.id, firstName: driver.firstName, lastName: driver.lastName },
          vehicle: { id: vehicle.id, licensePlate: vehicle.licensePlate, seats: vehicle.seats },
          stops: stopsOfTrip,
          passengers: trip.passengers.map((one) => {
            const passenger = passengers.find((p) => p.id === one.passengerId)!;
            return {
              id: id(),
              passenger: { id: passenger.id, firstName: passenger.firstName, lastName: passenger.lastName },
              homeStopId: stopsOfTrip[one.homeStop]!.id,
              destinationStopId: stopsOfTrip[one.destinationStop]!.id,
              status: one.status,
            };
          }),
        });
        // Un recorrido con viajes ya no se borra (RN-32).
        route.used = true;
        return tripId;
      },
      // En memoria todo va de a uno: no hace falta bloquear.
      async lock() {},
      marks: async (_scope, tripId) =>
        marks
          .filter((mark) => mark.tripId === tripId)
          .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime() || Number(a.id - b.id))
          .map(({ id: markId, tripPassengerId, status, clientId, capturedAt, correctsMarkId }) => ({
            id: markId,
            tripPassengerId,
            status,
            clientId,
            capturedAt,
            correctsMarkId,
          })),
      async saveMarks(scope, tripId, newMarks, statuses) {
        for (const mark of newMarks) {
          if (marks.some((one) => one.clientId === mark.clientId)) throw new Error('duplicate mark client_id');
          marks.push({ ...mark, id: id(), tripId });
        }
        setStatuses(ownTrip(scope, tripId), statuses);
      },
      async updateStop(scope, tripId, stopId, times, statuses) {
        const trip = ownTrip(scope, tripId);
        Object.assign(
          trip.stops.find((stop) => stop.id === stopId)!,
          times,
        );
        setStatuses(trip, statuses);
      },
      async close(scope, tripId, data) {
        Object.assign(ownTrip(scope, tripId), data);
      },
      findInProgressBefore: async (before) =>
        fullTrips
          .filter((trip) => trip.status === 'IN_PROGRESS' && trip.date < before)
          .map((trip) => ({
            id: trip.id,
            companyId: trip.companyId,
            date: trip.date,
            timeZone: companies.find((company) => company.id === trip.companyId)!.timeZone,
          })),
      async companiesInProgress(companyId) {
        const ids = new Set(fullTrips.filter((trip) => trip.status === 'IN_PROGRESS').map((trip) => trip.companyId));
        return companies
          .filter((one) => ids.has(one.id) && (companyId === undefined || one.id === companyId))
          .sort((a, b) => a.name.localeCompare(b.name) || Number(a.id - b.id))
          .map(({ id, name }) => ({ id, name }));
      },
      async autoClose(scope, tripId, finishedAt) {
        const trip = ownTrip(scope, tripId);
        if (trip.status !== 'IN_PROGRESS') return false;
        Object.assign(trip, { status: 'AUTO_CLOSED', finishedAt });
        return true;
      },
      async markArriving(scope, tripId, tripPassengerIds, now) {
        // Uno de otra empresa no existe (RN-08).
        ownTrip(scope, tripId);
        for (const id of tripPassengerIds) arrivingNotified.set(id, arrivingNotified.get(id) ?? now);
      },
    },

    locations: {
      async save(tripId, points, receivedAt) {
        // Como el índice único (trip_id, captured_at): un punto repetido no se guarda dos veces.
        const fresh = points.filter(
          (point, index) =>
            !locations.some(
              (one) => one.tripId === tripId && one.capturedAt.getTime() === point.capturedAt.getTime(),
            ) && points.findIndex((other) => other.capturedAt.getTime() === point.capturedAt.getTime()) === index,
        );
        locations.push(...fresh.map((point) => ({ ...point, tripId, receivedAt })));
        return fresh.length;
      },
      path: async (scope, tripId) =>
        locations
          .filter(
            (one) =>
              one.tripId === tripId &&
              fullTrips.some((trip) => trip.id === tripId && trip.companyId === scope.companyId),
          )
          .sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime())
          .map(({ tripId: _trip, receivedAt: _received, ...point }) => point),
      async latest(scope, tripIds) {
        const result = new Map<bigint, LocationRecord>();
        for (const tripId of tripIds) {
          const points = await repositories.locations.path(scope, tripId);
          if (points.length > 0) result.set(tripId, points.at(-1)!);
        }
        return result;
      },
    },

    routes: {
      async list(scope, { status, destinationId, driverId, weekday, page, pageSize }) {
        const rows = routes
          .filter(
            (route) =>
              route.companyId === scope.companyId &&
              (status === undefined || route.status === status) &&
              (destinationId === undefined || route.destinations.some((one) => one.destinationId === destinationId)) &&
              (driverId === undefined || route.driverId === driverId) &&
              (weekday === undefined || route.weekdays.includes(weekday)),
          )
          .sort((a, b) => a.departureTime.localeCompare(b.departureTime) || byId(a, b));
        return { data: rows.slice((page - 1) * pageSize, page * pageSize).map(routeRecord), total: rows.length };
      },
      async activeDepartures() {
        return routes
          .filter((route) => route.status === 'ACTIVE')
          .flatMap((route) => {
            const company = companies.find((one) => one.id === route.companyId);
            if (!company || !['TRIAL', 'ACTIVE'].includes(company.status)) return [];
            const { id, companyId, weekdays, departureTime } = route;
            return [{ id, companyId, timeZone: company.timeZone, weekdays: [...weekdays], departureTime }];
          });
      },
      async findById(scope, routeId) {
        const route = scopedRoute(scope, routeId);
        return route ? routeRecord(route) : null;
      },
      lock: async () => {},
      create: async (scope, data, now) =>
        addRoute(scope.companyId, null, data.name, { ...data, status: 'DRAFT', wizardStep: 1, createdAt: now }).id,
      async update(scope, routeId, changes: RouteChanges) {
        Object.assign(ownRoute(scope, routeId), changes);
      },
      isUsed: async (scope, routeId) => ownRoute(scope, routeId).used,
      async delete(scope, routeId) {
        const route = ownRoute(scope, routeId);
        for (const other of routes) if (other.pairedRouteId === routeId) other.pairedRouteId = null;
        removeWhere(stops, (stop) => stop.routeId === routeId);
        removeWhere(assignments, (one) => one.routeId === routeId);
        removeWhere(routes, (one) => one === route);
      },
      async setDestinations(scope, routeId, list) {
        ownRoute(scope, routeId).destinations = list.map((one) => ({ ...one, minutes: 0 }));
      },
      async assign(scope, routeId, { passengerId, startDate, endDate }) {
        ownRoute(scope, routeId);
        const assignment = { id: id(), routeId, passengerId, startDate, endDate, deactivatedAt: null };
        assignments.push(assignment);
        return assignment.id;
      },
      async setAssignmentDates(_scope, assignmentId, dates) {
        Object.assign(
          assignments.find((one) => one.id === assignmentId)!,
          dates,
        );
      },
      async unassign(scope, passengerId, routeId, now) {
        const mine = assignments.filter(
          (one) =>
            one.passengerId === passengerId &&
            one.deactivatedAt === null &&
            (routeId === undefined || one.routeId === routeId) &&
            scopedRoute(scope, one.routeId),
        );
        for (const assignment of mine) assignment.deactivatedAt = now;
        return mine.map((one) => one.routeId);
      },
      idsOfPassengers: async (scope, passengerIds) =>
        routes
          .filter(
            (route) =>
              route.companyId === scope.companyId &&
              assignments.some(
                (one) =>
                  one.routeId === route.id && one.deactivatedAt === null && passengerIds.includes(one.passengerId),
              ),
          )
          .map((route) => route.id),
      idsOfDestination: async (scope, destinationId) =>
        routes
          .filter(
            (route) =>
              route.companyId === scope.companyId &&
              route.destinations.some((one) => one.destinationId === destinationId),
          )
          .map((route) => route.id),
      async createStop(scope, routeId, data) {
        ownRoute(scope, routeId);
        const stop = {
          id: id(),
          routeId,
          ...data,
          sortOrder: 0,
          minutesFromDeparture: 0,
          active: true,
          used: false,
          passengers: [],
        };
        stops.push(stop);
        return stop.id;
      },
      async updateStop(scope, stopId, changes) {
        Object.assign(ownStop(scope, stopId), changes);
      },
      async removeStop(scope, stopId) {
        const stop = ownStop(scope, stopId);
        if (stop.used) stop.active = false;
        else removeWhere(stops, (one) => one === stop);
      },
      async setStopOrder(scope, routeId, stopIds) {
        ownRoute(scope, routeId);
        stopIds.forEach((stopId, index) => (ownStop(scope, stopId).sortOrder = index + 1));
      },
      async linkPassenger(scope, stopId, link) {
        const stop = ownStop(scope, stopId);
        stop.passengers = [...stop.passengers, link];
      },
      async unlinkPassenger(scope, stopId, link) {
        const stop = ownStop(scope, stopId);
        stop.passengers = stop.passengers.filter(
          (one) => one.passengerId !== link.passengerId || one.addressId !== link.addressId,
        );
      },
      async setMinutes(scope, routeId, minutes) {
        const route = ownRoute(scope, routeId);
        for (const [stopId, value] of minutes.stops) ownStop(scope, stopId).minutesFromDeparture = value;
        route.destinations = route.destinations.map((one) => ({
          ...one,
          minutes: minutes.destinations.get(one.destinationId)!,
        }));
      },
      travelers: async (scope, passengerIds) =>
        passengers
          .filter((p) => p.companyId === scope.companyId && passengerIds.includes(p.id) && p.status === 'READY')
          .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName) || byId(a, b))
          .map((p) => ({
            ...passengerPerson(p.id),
            ridesOutbound: p.ridesOutbound,
            ridesReturn: p.ridesReturn,
            destinationId: p.destinationId,
            addresses: addresses
              .filter((a) => a.familyId === p.familyId && a.active && a.status === 'ACCEPTED')
              .map((a) => ({ id: a.id, shortName: a.shortName, ...pointOf(a) })),
            plan: weeklyPlans.find((plan) => plan.passengerId === p.id)?.entries ?? [],
          })),
      exceptionsOn: async (_scope, passengerIds, direction, date) => ({
        addresses: new Map(
          addressesByDate
            .filter(
              (one) =>
                !one.canceled &&
                one.date === date &&
                one.direction === direction &&
                passengerIds.includes(one.passengerId!),
            )
            .map((one) => [one.passengerId!, one.addressId]),
        ),
        absent: new Set(
          absences
            .filter(
              (one) =>
                passengerIds.includes(one.passengerId) &&
                !one.canceledAt &&
                (one.direction === 'BOTH' || one.direction === direction) &&
                one.from <= date &&
                one.to >= date,
            )
            .map((one) => one.passengerId),
        ),
      }),
    },

    addressesByDate: (() => {
      type Stored = (typeof addressesByDate)[number];
      const record = (one: Stored): AddressByDateRecord => {
        const address = addresses.find((a) => a.id === one.addressId)!;
        return {
          id: one.id!,
          passengerId: one.passengerId!,
          date: one.date,
          direction: one.direction!,
          address: { id: address.id, shortName: address.shortName, addressLine: address.addressLine },
          createdAt: one.createdAt ?? new Date(0),
        };
      };
      const own = (scope: CompanyScope, one: Stored) =>
        !one.canceled && passengers.some((p) => p.id === one.passengerId && p.companyId === scope.companyId);
      const repository: AddressByDateRepository = {
        listFrom: async (scope, passengerId, from) =>
          addressesByDate
            .filter((one) => own(scope, one) && one.passengerId === passengerId && one.date >= from)
            .sort(
              (a, b) =>
                a.date.localeCompare(b.date) || a.direction!.localeCompare(b.direction!) || Number(a.id! - b.id!),
            )
            .map(record),
        async find(scope, passengerId, changeId) {
          const found = addressesByDate.find(
            (one) => one.id === changeId && own(scope, one) && one.passengerId === passengerId,
          );
          return found ? record(found) : null;
        },
        async create(scope, change) {
          if (!passengers.some((p) => p.id === change.passengerId && p.companyId === scope.companyId)) {
            throw new Error('passenger of another company');
          }
          const stored: Stored = { ...change, id: id(), canceled: false };
          addressesByDate.push(stored);
          return record(stored);
        },
        async cancel(scope, changeId) {
          const found = addressesByDate.find((one) => one.id === changeId && own(scope, one));
          if (found) found.canceled = true;
        },
      };
      return repository;
    })(),
    absences: (() => {
      type Stored = (typeof absences)[number];
      const record = (one: Stored): AbsenceRecord => ({
        id: one.id!,
        passengerId: one.passengerId,
        startDate: one.from,
        endDate: one.to,
        direction: one.direction,
        source: one.source ?? 'COMPANY',
        createdAt: one.createdAt ?? new Date(0),
      });
      const own = (scope: CompanyScope, one: Stored) =>
        !one.canceledAt && passengers.some((p) => p.id === one.passengerId && p.companyId === scope.companyId);
      const find = (scope: CompanyScope, id: bigint) => absences.find((one) => one.id === id && own(scope, one));
      const repository: AbsenceRepository = {
        listFrom: async (scope, passengerId, from) =>
          absences
            .filter((one) => own(scope, one) && one.passengerId === passengerId && one.to >= from)
            .sort((a, b) => a.from.localeCompare(b.from) || Number(a.id! - b.id!))
            .map(record),
        async find(scope, passengerId, id) {
          const found = find(scope, id);
          return found?.passengerId === passengerId ? record(found) : null;
        },
        listBetween: async (scope, passengerId, from, to) =>
          absences
            .filter((one) => own(scope, one) && one.passengerId === passengerId && one.from <= to && one.to >= from)
            .sort((a, b) => a.from.localeCompare(b.from) || Number(a.id! - b.id!))
            .map(record),
        async create(scope, { startDate, endDate, ...absence }) {
          if (!passengers.some((p) => p.id === absence.passengerId && p.companyId === scope.companyId)) {
            throw new Error('passenger of another company');
          }
          const stored: Stored = { ...absence, id: id(), from: startDate, to: endDate, canceledAt: null };
          absences.push(stored);
          return record(stored);
        },
        async setEndDate(scope, absenceId, endDate) {
          const found = find(scope, absenceId);
          if (found) found.to = endDate;
        },
        async cancel(scope, absenceId, at) {
          const found = find(scope, absenceId);
          if (found) found.canceledAt = at;
        },
      };
      return repository;
    })(),
    weeklyPlans: {
      async list(_scope, passengerId) {
        const entries = weeklyPlans.find((plan) => plan.passengerId === passengerId)?.entries ?? [];
        return [...entries]
          .sort((a, b) => a.weekday - b.weekday || a.direction.localeCompare(b.direction))
          .map(({ weekday, direction, addressId, destinationId }) => ({
            weekday,
            direction,
            address: { id: addressId, shortName: addresses.find((a) => a.id === addressId)!.shortName },
            destination: {
              id: destinationId,
              name: destinations.find((d) => d.id === destinationId)?.name ?? 'Colegio',
            },
          }));
      },
      async replace(_scope, passengerId, entries) {
        const plan = weeklyPlans.find((one) => one.passengerId === passengerId);
        if (plan) plan.entries = entries;
        else weeklyPlans.push({ passengerId, entries });
      },
    },

    familyMembers: {
      activeLinks: async (scope, userId) =>
        activeFamily(userId, scope.companyId).map((f) => ({ passengerId: f.passengerId, type: f.role })),
      listActive: async (scope, passengerIds) =>
        familyRoles
          .filter((f) => f.companyId === scope.companyId && f.active && passengerIds.includes(f.passengerId))
          .sort((a, b) => b.role.localeCompare(a.role) || byId(a, b))
          .map((f) => {
            const user = find(f.userId)!;
            return {
              id: f.id,
              userId: f.userId,
              passengerId: f.passengerId,
              type: f.role,
              firstName: user.firstName,
              lastName: user.lastName,
              phone: user.phone,
            };
          }),
      async deactivate(scope, linkId) {
        familyRoles.find((f) => f.id === linkId && f.companyId === scope.companyId)!.active = false;
      },
      isActiveGuardian: async (scope, userId, passengerId) =>
        familyRoles.some(
          (f) =>
            f.userId === userId &&
            f.passengerId === passengerId &&
            f.companyId === scope.companyId &&
            f.role === 'GUARDIAN' &&
            f.active,
        ),
      async find(scope, userId, passengerId) {
        const link = familyRoles.find(
          (f) => f.userId === userId && f.passengerId === passengerId && f.companyId === scope.companyId,
        );
        return link ? { id: link.id, type: link.role, active: link.active } : null;
      },
      async activate(scope, link) {
        const passenger = passengers.find((p) => p.id === link.passengerId && p.companyId === scope.companyId);
        if (!passenger) throw new Error('passenger not in company');
        const existing = familyRoles.find((f) => f.userId === link.userId && f.passengerId === link.passengerId);
        if (existing) {
          Object.assign(existing, { role: link.type, active: true });
          return existing.id;
        }
        const created: StoredFamilyRole = {
          id: id(),
          userId: link.userId,
          companyId: scope.companyId,
          passengerId: link.passengerId,
          role: link.type,
          active: true,
          invitedBy: link.invitedBy,
        };
        familyRoles.push(created);
        return created.id;
      },
    },
  };

  /** Una familia de la empresa, sin nadie todavía. */
  function addFamilyGroup(companyId: bigint, name = 'Familia Pérez') {
    const family: StoredFamily = { id: id(), companyId, name };
    families.push(family);
    return family;
  }

  /** Un pasajero de la empresa (E-04). */
  function addPassenger(companyId: bigint, data: Partial<Omit<StoredPassenger, 'id' | 'companyId'>> = {}) {
    const passenger: StoredPassenger = {
      id: id(),
      companyId,
      familyId: data.familyId ?? addFamilyGroup(companyId).id,
      firstName: 'Tomás',
      lastName: 'Pérez',
      documentNumber: null,
      status: 'WAITING_FOR_FAMILY',
      destinationId: 0n,
      ridesOutbound: true,
      ridesReturn: true,
      activatedAt: null,
      deactivatedAt: data.status === 'INACTIVE' ? new Date('2026-12-10T12:00:00Z') : null,
      createdAt: new Date('2026-12-01T12:00:00Z'),
      ...data,
    };
    passengers.push(passenger);
    return passenger;
  }

  /** Un recorrido de la empresa, de lunes a viernes a las 7:00, sin destinos ni pasajeros. */
  function addRoute(
    companyId: bigint,
    driverId: bigint | null,
    name = 'Ida escuela',
    data: Partial<Omit<StoredRoute, 'id' | 'companyId' | 'driverId' | 'name'>> = {},
  ) {
    const route: StoredRoute = {
      id: id(),
      companyId,
      name,
      direction: 'OUTBOUND',
      status: 'ACTIVE',
      driverId,
      vehicleId: null,
      pairedRouteId: null,
      wizardStep: null,
      weekdays: [1, 2, 3, 4, 5],
      departureTime: '07:00',
      destinations: [],
      used: false,
      createdAt: new Date('2026-12-01T12:00:00Z'),
      ...data,
    };
    routes.push(route);
    return route;
  }

  /** Crea una empresa con datos de ejemplo. */
  function createCompany(data: Partial<CompanyRecord> = {}): CompanyRecord {
    const company: CompanyRecord = {
      id: id(),
      name: 'Transporte',
      country: 'UY',
      timeZone: 'America/Montevideo',
      taxId: null,
      contactName: 'Contacto',
      contactPhone: '099 000 000',
      contactEmail: 'contacto@test.local',
      status: 'ACTIVE',
      trialEndsOn: null,
      billingDay: 1,
      createdAt: new Date('2026-12-01T12:00:00Z'),
      ...data,
    };
    companies.push(company);
    return company;
  }

  return {
    repositories,
    messages,
    quickMessages,
    history,
    users,
    sessions,
    devices,
    notifications,
    pushDeliveries,
    arrivingNotified,
    attempts,
    resets,
    companies,
    members,
    routes,
    stops,
    absences,
    marks,
    locations,
    /** Los viajes con su foto, para armar un historial sin esperar días. */
    fullTrips,
    vehicles,
    destinations,
    changeLog,
    parameters,
    priceTiers,
    membershipPayments,
    suspensions,
    termsVersions,
    consents,
    periods,
    /** Una franja de precio vigente desde 2026 (P-05). */
    addPriceTier(data: Partial<Omit<StoredPriceTier, 'id'>> = {}) {
      const tier: StoredPriceTier = {
        id: id(),
        minPassengers: 1,
        maxPassengers: null,
        priceUsd: '30.00',
        validFrom: '2026-01-01',
        validTo: null,
        ...data,
      };
      priceTiers.push(tier);
      return tier;
    },
    setDatabaseUp: (up: boolean) => {
      databaseUp = up;
    },
    createCompany,
    addPassenger,
    addFamilyGroup,
    passengers,
    families,
    addresses,
    addressChanges,
    weeklyPlans,
    assignments,
    addressesByDate,
    /** Un destino activo de la empresa (R-14). */
    addDestination(companyId: bigint, name = 'Colegio', active = true) {
      const destination: StoredDestination = {
        id: id(),
        companyId,
        name,
        addressLine: 'Calle 1',
        lat: -34.9,
        lng: -56.16,
        active,
        createdAt: new Date('2026-12-01T12:00:00Z'),
      };
      destinations.push(destination);
      return destination;
    },
    /** Un domicilio aceptado de la familia (E-05). */
    addAddress(familyId: bigint, data: Partial<StoredAddress> = {}) {
      const address: StoredAddress = {
        id: id(),
        familyId,
        shortName: 'Casa',
        addressLine: 'Rivera 2100',
        lat: -34.9001,
        lng: -56.1605,
        status: 'ACCEPTED',
        active: true,
        createdBy: 0n,
        createdAt: new Date('2026-12-01T12:00:00Z'),
        ...data,
      };
      addresses.push(address);
      return address;
    },
    /** Una parada vacía al final del recorrido. */
    addStop(routeId: bigint, place: { lat: number; lng: number }) {
      const { lat, lng } = place;
      const stop: StoredStop = {
        id: id(),
        routeId,
        name: 'Parada',
        addressLine: 'Calle 1',
        lat,
        lng,
        manual: true,
        sortOrder: 99,
        minutesFromDeparture: 0,
        active: true,
        used: false,
        passengers: [],
      };
      stops.push(stop);
      return stop;
    },
    /** Suma al pasajero a un recorrido (por defecto uno nuevo, sin destinos), sin fin o hasta `endDate` inclusive (R-04). */
    assign(passengerId: bigint, endDate: string | null = null, chosen?: bigint) {
      const { companyId } = passengers.find((p) => p.id === passengerId)!;
      const routeId = chosen ?? addRoute(companyId, null).id;
      const assignment: StoredAssignment = {
        id: id(),
        routeId,
        passengerId,
        startDate: null,
        endDate,
        deactivatedAt: null,
      };
      assignments.push(assignment);
      return assignment;
    },
    familyRoles,
    invitations,
    /** Hace a esa persona responsable o autorizado de un pasajero. */
    addFamily(userId: bigint, passengerId: bigint, role: 'GUARDIAN' | 'AUTHORIZED' = 'GUARDIAN') {
      const passenger = passengers.find((p) => p.id === passengerId)!;
      familyRoles.push({
        id: id(),
        userId,
        companyId: passenger.companyId,
        passengerId,
        role,
        active: true,
        invitedBy: null,
      });
    },
    /**
     * Le da a un usuario roles en una empresa (la crea si no existe): ADMIN y DRIVER como miembro,
     * GUARDIAN y AUTHORIZED como familia de un pasajero.
     */
    addCompany(
      userId: bigint,
      company: { id?: bigint; name?: string; status?: CompanyStatus; roles: CompanyRole[] },
    ): CompanyRecord {
      const stored =
        (company.id !== undefined && findCompany(company.id)) ||
        createCompany({
          ...(company.id !== undefined && { id: company.id }),
          ...(company.name && { name: company.name }),
          ...(company.status && { status: company.status }),
        });
      for (const role of company.roles) {
        if (role === 'ADMIN' || role === 'DRIVER') {
          members.push({
            id: id(),
            userId,
            companyId: stored.id,
            role,
            status: 'ACTIVE',
            deactivatedAt: null,
            createdAt: new Date('2026-12-01T12:00:00Z'),
          });
        } else {
          const passenger = addPassenger(stored.id);
          familyRoles.push({
            id: id(),
            userId,
            companyId: stored.id,
            passengerId: passenger.id,
            role,
            active: true,
            invitedBy: null,
          });
        }
      }
      return stored;
    },
    addRoute,
    addVehicle(companyId: bigint, regularDriverId: bigint | null, data: Partial<StoredVehicle> = {}) {
      const vehicleId = id();
      const vehicle: StoredVehicle = {
        id: vehicleId,
        companyId,
        licensePlate: `SAA ${1000n + vehicleId}`,
        seats: 15,
        regularDriverId,
        active: true,
        createdAt: new Date('2026-12-01T12:00:00Z'),
        ...data,
      };
      vehicles.push(vehicle);
      return vehicle;
    },
    /** Un viaje en curso de ese conductor, en una empresa (o en ninguna en particular). */
    setTripInProgress: (userId: bigint, companyId: bigint | null = null) => {
      trips.push({ companyId, driverId: userId });
    },
    makeSystemAdmin: (userId: bigint) => {
      find(userId)!.isSystemAdmin = true;
    },
    attachDevice: (sessionFamily: string) => {
      const device = {
        id: id(),
        userId: sessions.find((s) => s.tokenFamily === sessionFamily)!.userId,
        pushToken: `token-${nextId}`,
        platform: 'ANDROID' as const,
        lastUsedAt: new Date(),
      };
      devices.push(device);
      for (const session of sessions) if (session.tokenFamily === sessionFamily) session.deviceId = device.id;
      return device;
    },
  };
}

export type MemoryRepositories = ReturnType<typeof memoryRepositories>;
