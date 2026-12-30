import type { RouteDirection, RouteStatus } from '@micros/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { fromDbDate, fromDbTime, toDbDate, toDbTime } from '../lib/dates';
import type { Traveler } from '../lib/route-plan';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

interface Place {
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
}

export interface RouteDestinationRecord extends Place {
  /** El id del destino. */
  id: bigint;
  entryTime: string | null;
  departureTime: string | null;
  minutesFromDeparture: number;
}

export interface StopRecord extends Place {
  id: bigint;
  manual: boolean;
  minutesFromDeparture: number;
  /** Quién sube o baja ahí, y por qué domicilio. */
  passengers: { id: bigint; firstName: string; lastName: string; addressId: bigint }[];
}

export interface AssignmentRecord {
  id: bigint;
  passenger: { id: bigint; firstName: string; lastName: string };
  startDate: string | null;
  endDate: string | null;
}

/** Un sentido de un recorrido, con sus destinos, paradas y pasajeros en orden (RN-30). */
export interface RouteRecord {
  id: bigint;
  name: string;
  direction: RouteDirection;
  /** 1 (lunes) a 7 (domingo). */
  weekdays: number[];
  departureTime: string;
  status: RouteStatus;
  wizardStep: number | null;
  pairedRouteId: bigint | null;
  vehicle: { id: bigint; licensePlate: string; seats: number } | null;
  driver: { id: bigint; firstName: string; lastName: string } | null;
  destinations: RouteDestinationRecord[];
  stops: StopRecord[];
  assignments: AssignmentRecord[];
  createdAt: Date;
}

export interface RouteChanges {
  name?: string;
  weekdays?: number[];
  departureTime?: string;
  vehicleId?: bigint | null;
  driverId?: bigint | null;
  wizardStep?: number | null;
  status?: RouteStatus;
  pairedRouteId?: bigint;
}

export interface RouteRepository {
  /** Los de la empresa, por hora de salida (R-17). */
  list(
    scope: CompanyScope,
    filter: {
      status?: RouteStatus | undefined;
      destinationId?: bigint | undefined;
      driverId?: bigint | undefined;
      weekday?: number | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ data: RouteRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<RouteRecord | null>;
  /** Bloquea el recorrido hasta que termine la transacción: dos cambios a la vez van de a uno. */
  lock(scope: CompanyScope, id: bigint, tx: Tx): Promise<void>;
  create(
    scope: CompanyScope,
    data: { name: string; direction: RouteDirection; weekdays: number[]; departureTime: string },
    now: Date,
    tx?: Tx,
  ): Promise<bigint>;
  update(scope: CompanyScope, id: bigint, changes: RouteChanges, tx?: Tx): Promise<void>;
  /** Si tuvo viajes o mensajes: no se borra (RN-32). */
  isUsed(scope: CompanyScope, id: bigint, tx?: Tx): Promise<boolean>;
  /** Lo borra con sus destinos, paradas y asignaciones. */
  delete(scope: CompanyScope, id: bigint, tx?: Tx): Promise<void>;
  /** Reemplaza los destinos, en ese orden (R-12). */
  setDestinations(
    scope: CompanyScope,
    id: bigint,
    destinations: { destinationId: bigint; entryTime: string | null; departureTime: string | null }[],
    tx?: Tx,
  ): Promise<void>;

  assign(
    scope: CompanyScope,
    id: bigint,
    data: { passengerId: bigint; startDate: string | null; endDate: string | null; createdBy: bigint },
    now: Date,
    tx?: Tx,
  ): Promise<bigint>;
  setAssignmentDates(
    scope: CompanyScope,
    assignmentId: bigint,
    dates: { startDate: string | null; endDate: string | null },
    tx?: Tx,
  ): Promise<void>;
  /** Saca al pasajero de ese recorrido, o de todos si no se dice cuál (E-16). Devuelve de cuáles salió. */
  unassign(
    scope: CompanyScope,
    passengerId: bigint,
    routeId: bigint | undefined,
    now: Date,
    tx?: Tx,
  ): Promise<bigint[]>;
  /** En qué recorridos está alguno de esos pasajeros. */
  idsOfPassengers(scope: CompanyScope, passengerIds: bigint[], tx?: Tx): Promise<bigint[]>;
  /** Qué recorridos van a ese destino. */
  idsOfDestination(scope: CompanyScope, destinationId: bigint, tx?: Tx): Promise<bigint[]>;

  /** La crea sin lugar en el orden: se lo da `setStopOrder`. */
  createStop(scope: CompanyScope, id: bigint, data: Place & { manual: boolean }, now: Date, tx?: Tx): Promise<bigint>;
  updateStop(
    scope: CompanyScope,
    stopId: bigint,
    changes: Partial<Place> & { manual?: boolean; minutesFromDeparture?: number },
    tx?: Tx,
  ): Promise<void>;
  /** La borra; si se usó en un viaje, la desactiva y queda para el historial (RN-32). */
  removeStop(scope: CompanyScope, stopId: bigint, tx?: Tx): Promise<void>;
  /** Guarda el orden de las paradas (R-01). */
  setStopOrder(scope: CompanyScope, id: bigint, stopIds: bigint[], tx?: Tx): Promise<void>;
  linkPassenger(
    scope: CompanyScope,
    stopId: bigint,
    link: { passengerId: bigint; addressId: bigint },
    tx?: Tx,
  ): Promise<void>;
  unlinkPassenger(
    scope: CompanyScope,
    stopId: bigint,
    link: { passengerId: bigint; addressId: bigint },
    tx?: Tx,
  ): Promise<void>;
  /** Guarda a cuántos minutos de la salida queda cada parada y destino (R-06). */
  setMinutes(
    scope: CompanyScope,
    id: bigint,
    minutes: { stops: Map<bigint, number>; destinations: Map<bigint, number> },
    tx?: Tx,
  ): Promise<void>;

  /** Los pasajeros Listos para asignar de esa lista, con sus domicilios aceptados y su plan (R-09). */
  travelers(scope: CompanyScope, passengerIds: bigint[], tx?: Tx): Promise<Traveler[]>;
  /**
   * Los recorridos activos de las empresas en prueba o activas, de toda la base, con la zona de su
   * empresa. Lo usa solo `delayedTripsJob` (N-07).
   */
  activeDepartures(): Promise<RouteDepartureRecord[]>;
  /** Lo que cambia en una fecha: domicilio elegido para ese día (F-19) y ausencias (F-11). */
  exceptionsOn(
    scope: CompanyScope,
    passengerIds: bigint[],
    direction: RouteDirection,
    date: string,
  ): Promise<{ addresses: Map<bigint, bigint>; absent: Set<bigint> }>;
}

export interface RouteDepartureRecord {
  id: bigint;
  companyId: bigint;
  timeZone: string;
  weekdays: number[];
  departureTime: string;
}

/** En la base los días son una máscara de bits: lunes = 1, martes = 2, miércoles = 4… */
export const weekdaysToMask = (weekdays: number[]): number =>
  weekdays.reduce((mask, day) => mask | (1 << (day - 1)), 0);
export const maskToWeekdays = (mask: number): number[] =>
  [1, 2, 3, 4, 5, 6, 7].filter((day) => mask & (1 << (day - 1)));

const personSelect = { select: { id: true, firstName: true, lastName: true } } as const;
const placeSelect = { name: true, addressLine: true, lat: true, lng: true } as const;

const select = {
  id: true,
  name: true,
  direction: true,
  weekdays: true,
  departureTime: true,
  status: true,
  wizardStep: true,
  pairedRouteId: true,
  createdAt: true,
  vehicle: { select: { id: true, licensePlate: true, seats: true } },
  driver: personSelect,
  routeDestinations: {
    select: {
      entryTime: true,
      departureTime: true,
      minutesFromDeparture: true,
      destination: { select: { id: true, ...placeSelect } },
    },
    orderBy: { sortOrder: 'asc' },
  },
  stops: {
    where: { active: true },
    select: {
      id: true,
      ...placeSelect,
      manual: true,
      minutesFromDeparture: true,
      stopPassengers: { select: { addressId: true, passenger: personSelect }, orderBy: { id: 'asc' } },
    },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  },
  routeAssignments: {
    where: { deactivatedAt: null },
    select: { id: true, startDate: true, endDate: true, passenger: personSelect },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.RouteSelect;

type Row = Prisma.RouteGetPayload<{ select: typeof select }>;

interface DbPlace {
  name: string;
  addressLine: string;
  lat: { toNumber(): number };
  lng: { toNumber(): number };
}

const place = (row: DbPlace): Place => ({
  name: row.name,
  addressLine: row.addressLine,
  lat: row.lat.toNumber(),
  lng: row.lng.toNumber(),
});
const dateOrNull = (value: Date | null) => value && fromDbDate(value);
const timeOrNull = (value: Date | null) => value && fromDbTime(value);

const toRecord = ({ routeDestinations, stops, routeAssignments, ...row }: Row): RouteRecord => ({
  ...row,
  weekdays: maskToWeekdays(row.weekdays),
  departureTime: fromDbTime(row.departureTime),
  destinations: routeDestinations.map(({ destination, ...one }) => ({
    id: destination.id,
    ...place(destination),
    entryTime: timeOrNull(one.entryTime),
    departureTime: timeOrNull(one.departureTime),
    minutesFromDeparture: one.minutesFromDeparture,
  })),
  stops: stops.map((stop) => ({
    id: stop.id,
    ...place(stop),
    manual: stop.manual,
    minutesFromDeparture: stop.minutesFromDeparture,
    passengers: stop.stopPassengers.map(({ passenger, addressId }) => ({ ...passenger, addressId })),
  })),
  assignments: routeAssignments.map((one) => ({
    id: one.id,
    passenger: one.passenger,
    startDate: dateOrNull(one.startDate),
    endDate: dateOrNull(one.endDate),
  })),
});

const ALL_MASKS = Array.from({ length: 128 }, (_, mask) => mask);

export function createRouteRepository(prisma: PrismaClient): RouteRepository {
  /** El recorrido tiene que ser de la empresa activa antes de escribir en sus tablas (RN-08). */
  async function owned(scope: CompanyScope, id: bigint, tx?: Tx) {
    const db = dbOf(prisma, tx);
    await db.route.findFirstOrThrow({ where: companyWhere(scope, { id }), select: { id: true } });
    return db;
  }
  async function ownedStop(scope: CompanyScope, id: bigint, tx?: Tx) {
    const db = dbOf(prisma, tx);
    await db.stop.findFirstOrThrow({ where: { id, route: companyWhere(scope) }, select: { id: true } });
    return db;
  }

  return {
    async list(scope, { status, destinationId, driverId, weekday, page, pageSize }) {
      const where = companyWhere(scope, {
        ...(status && { status }),
        ...(destinationId !== undefined && { routeDestinations: { some: { destinationId } } }),
        ...(driverId !== undefined && { driverId }),
        ...(weekday && { weekdays: { in: ALL_MASKS.filter((mask) => mask & (1 << (weekday - 1))) } }),
      });
      const [rows, total] = await Promise.all([
        prisma.route.findMany({
          where,
          select,
          orderBy: [{ departureTime: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.route.count({ where }),
      ]);
      return { data: rows.map(toRecord), total };
    },

    async findById(scope, id, tx) {
      const row = await dbOf(prisma, tx).route.findFirst({ where: companyWhere(scope, { id }), select });
      return row && toRecord(row);
    },

    async lock(scope, id, tx) {
      const { companyId } = companyWhere(scope);
      await dbOf(prisma, tx).$queryRaw`SELECT id FROM route WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
    },

    async create(scope, { weekdays, departureTime, ...data }, now, tx) {
      const { id } = await dbOf(prisma, tx).route.create({
        data: companyData(scope, {
          ...data,
          weekdays: weekdaysToMask(weekdays),
          departureTime: toDbTime(departureTime),
          wizardStep: 1,
          createdAt: now,
        }),
        select: { id: true },
      });
      return id;
    },

    async update(scope, id, { weekdays, departureTime, ...changes }, tx) {
      await dbOf(prisma, tx).route.update({
        where: companyWhere(scope, { id }),
        data: {
          ...changes,
          ...(weekdays && { weekdays: weekdaysToMask(weekdays) }),
          ...(departureTime && { departureTime: toDbTime(departureTime) }),
        },
        select: { id: true },
      });
    },

    async isUsed(scope, id, tx) {
      const count = await dbOf(prisma, tx).route.count({
        where: companyWhere(scope, { id, OR: [{ trips: { some: {} } }, { messages: { some: {} } }] }),
      });
      return count > 0;
    },

    async delete(scope, id, tx) {
      const db = await owned(scope, id, tx);
      await db.route.updateMany({ where: companyWhere(scope, { pairedRouteId: id }), data: { pairedRouteId: null } });
      await db.stopPassenger.deleteMany({ where: { stop: { routeId: id } } });
      await db.stop.deleteMany({ where: { routeId: id } });
      await db.routeAssignment.deleteMany({ where: { routeId: id } });
      await db.routeDestination.deleteMany({ where: { routeId: id } });
      await db.route.delete({ where: { id } });
    },

    async setDestinations(scope, id, destinations, tx) {
      const db = await owned(scope, id, tx);
      await db.routeDestination.deleteMany({ where: { routeId: id } });
      await db.routeDestination.createMany({
        data: destinations.map(({ destinationId, entryTime, departureTime }, index) => ({
          routeId: id,
          destinationId,
          sortOrder: index + 1,
          entryTime: entryTime && toDbTime(entryTime),
          departureTime: departureTime && toDbTime(departureTime),
        })),
      });
    },

    async assign(scope, routeId, { startDate, endDate, ...data }, now, tx) {
      const db = await owned(scope, routeId, tx);
      const row = await db.routeAssignment.create({
        data: {
          ...data,
          routeId,
          startDate: startDate && toDbDate(startDate),
          endDate: endDate && toDbDate(endDate),
          createdAt: now,
        },
        select: { id: true },
      });
      return row.id;
    },

    async setAssignmentDates(scope, id, { startDate, endDate }, tx) {
      await dbOf(prisma, tx).routeAssignment.update({
        where: { id, route: companyWhere(scope) },
        data: { startDate: startDate && toDbDate(startDate), endDate: endDate && toDbDate(endDate) },
      });
    },

    async unassign(scope, passengerId, routeId, now, tx) {
      const db = dbOf(prisma, tx);
      const where = {
        passengerId,
        deactivatedAt: null,
        route: companyWhere(scope),
        ...(routeId !== undefined && { routeId }),
      };
      const rows = await db.routeAssignment.findMany({ where, select: { routeId: true }, orderBy: { id: 'asc' } });
      await db.routeAssignment.updateMany({ where, data: { deactivatedAt: now } });
      return rows.map((row) => row.routeId);
    },

    async idsOfPassengers(scope, passengerIds, tx) {
      const rows = await dbOf(prisma, tx).route.findMany({
        where: companyWhere(scope, {
          routeAssignments: { some: { passengerId: { in: passengerIds }, deactivatedAt: null } },
        }),
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      return rows.map((row) => row.id);
    },

    async idsOfDestination(scope, destinationId, tx) {
      const rows = await dbOf(prisma, tx).route.findMany({
        where: companyWhere(scope, { routeDestinations: { some: { destinationId } } }),
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      return rows.map((row) => row.id);
    },

    async createStop(scope, routeId, data, now, tx) {
      const db = await owned(scope, routeId, tx);
      const row = await db.stop.create({
        data: { ...data, routeId, sortOrder: 0, minutesFromDeparture: 0, createdAt: now },
        select: { id: true },
      });
      return row.id;
    },

    async updateStop(scope, id, changes, tx) {
      await dbOf(prisma, tx).stop.update({ where: { id, route: companyWhere(scope) }, data: changes });
    },

    async removeStop(scope, id, tx) {
      const db = await ownedStop(scope, id, tx);
      const used = await db.tripStop.count({ where: { stopId: id } });
      if (used > 0) await db.stop.update({ where: { id }, data: { active: false } });
      else await db.stop.delete({ where: { id } });
    },

    async setStopOrder(scope, routeId, stopIds, tx) {
      const db = await owned(scope, routeId, tx);
      for (const [index, id] of stopIds.entries()) {
        await db.stop.update({ where: { id, routeId }, data: { sortOrder: index + 1 } });
      }
    },

    async linkPassenger(scope, stopId, link, tx) {
      const db = await ownedStop(scope, stopId, tx);
      await db.stopPassenger.create({ data: { stopId, ...link } });
    },

    async unlinkPassenger(scope, stopId, link, tx) {
      await dbOf(prisma, tx).stopPassenger.deleteMany({
        where: { stopId, ...link, stop: { route: companyWhere(scope) } },
      });
    },

    async setMinutes(scope, routeId, { stops, destinations }, tx) {
      const db = await owned(scope, routeId, tx);
      for (const [id, minutesFromDeparture] of stops) {
        await db.stop.updateMany({ where: { id, routeId }, data: { minutesFromDeparture } });
      }
      for (const [destinationId, minutesFromDeparture] of destinations) {
        await db.routeDestination.updateMany({ where: { routeId, destinationId }, data: { minutesFromDeparture } });
      }
    },

    async activeDepartures() {
      const rows = await prisma.route.findMany({
        where: { status: 'ACTIVE', company: { status: { in: ['TRIAL', 'ACTIVE'] } } },
        select: {
          id: true,
          companyId: true,
          weekdays: true,
          departureTime: true,
          company: { select: { timeZone: true } },
        },
        orderBy: { id: 'asc' },
      });
      return rows.map((row) => ({
        id: row.id,
        companyId: row.companyId,
        timeZone: row.company.timeZone,
        weekdays: maskToWeekdays(row.weekdays),
        departureTime: fromDbTime(row.departureTime),
      }));
    },

    async travelers(scope, passengerIds, tx) {
      const rows = await dbOf(prisma, tx).passenger.findMany({
        where: companyWhere(scope, { id: { in: passengerIds }, status: 'READY' as const }),
        select: {
          ...personSelect.select,
          ridesOutbound: true,
          ridesReturn: true,
          destinationId: true,
          weeklyPlans: { select: { weekday: true, direction: true, addressId: true, destinationId: true } },
          family: {
            select: {
              addresses: {
                where: { active: true, status: 'ACCEPTED' },
                select: { id: true, shortName: true, addressLine: true, lat: true, lng: true },
                orderBy: { id: 'asc' },
              },
            },
          },
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ family, weeklyPlans, ...row }) => ({
        ...row,
        addresses: family.addresses.map((one) => ({ ...one, lat: one.lat.toNumber(), lng: one.lng.toNumber() })),
        plan: weeklyPlans,
      }));
    },

    async exceptionsOn(scope, passengerIds, direction, date) {
      const passenger = companyWhere(scope, { id: { in: passengerIds } });
      const day = toDbDate(date);
      const [changes, absences] = await Promise.all([
        prisma.addressByDate.findMany({
          where: { passenger, direction, date: day, canceledAt: null },
          select: { passengerId: true, addressId: true },
          // Si hay más de uno, vale el último.
          orderBy: { id: 'asc' },
        }),
        prisma.absence.findMany({
          where: {
            passenger,
            direction: { in: [direction, 'BOTH'] },
            startDate: { lte: day },
            endDate: { gte: day },
            canceledAt: null,
          },
          select: { passengerId: true },
        }),
      ]);
      return {
        addresses: new Map(changes.map((change) => [change.passengerId, change.addressId])),
        absent: new Set(absences.map((absence) => absence.passengerId)),
      };
    },
  };
}
