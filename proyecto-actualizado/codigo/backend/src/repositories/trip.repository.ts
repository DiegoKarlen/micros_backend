import type { MarkStatus, RouteDirection, TripPassengerStatus, TripStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, fromDbTime, toDbDate, toDbTime } from '../lib/dates';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

type Person = { id: bigint; firstName: string; lastName: string };

export interface TripStopRecord {
  id: bigint;
  type: 'ADDRESS' | 'DESTINATION';
  stopId: bigint | null;
  destinationId: bigint | null;
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
  estimatedTime: string | null;
  arrivedAt: Date | null;
  departedAt: Date | null;
}

export interface TripPassengerRecord {
  id: bigint;
  passenger: Person;
  homeStopId: bigint;
  destinationStopId: bigint;
  status: TripPassengerStatus;
}

/** Un viaje con su foto: paradas en orden y pasajeros (RN-41). */
export interface TripRecord {
  id: bigint;
  route: { id: bigint; name: string };
  date: string;
  direction: RouteDirection;
  status: TripStatus;
  clientId: string;
  startedAt: Date;
  finishedAt: Date | null;
  cancellationReason: string | null;
  driver: Person;
  vehicle: { id: bigint; licensePlate: string; seats: number };
  stops: TripStopRecord[];
  passengers: TripPassengerRecord[];
}

/** Lo que se copia al iniciar. Cada pasajero dice su parada y su destino por su lugar en `stops`. */
export interface NewTrip {
  routeId: bigint;
  date: string;
  direction: RouteDirection;
  driverId: bigint;
  vehicleId: bigint;
  clientId: string;
  startedAt: Date;
  stops: Omit<TripStopRecord, 'id' | 'arrivedAt' | 'departedAt'>[];
  passengers: { passengerId: bigint; homeStop: number; destinationStop: number; status: 'PENDING' | 'NOT_RIDING' }[];
}

/** Filtros del historial (V-16, H-07). Las fechas son las del viaje, las dos incluidas. */
export interface TripFilters {
  from?: string;
  to?: string;
  routeId?: bigint;
  destinationId?: bigint;
  driverId?: bigint;
  status?: TripStatus;
  page: number;
  pageSize: number;
}

/** Un viaje del historial, con el estado de cada pasajero para contarlos. */
export interface TripSummaryRecord {
  id: bigint;
  route: { id: bigint; name: string };
  date: string;
  direction: RouteDirection;
  status: TripStatus;
  startedAt: Date;
  finishedAt: Date | null;
  driver: Person;
  vehicle: { id: bigint; licensePlate: string };
  statuses: TripPassengerStatus[];
}

/** Un viaje en el que fue el pasajero, con cómo le fue (H-03). */
export interface AttendanceTripRecord {
  id: bigint;
  route: { id: bigint; name: string };
  date: string;
  direction: RouteDirection;
  status: TripStatus;
  startedAt: Date;
  passengerStatus: TripPassengerStatus;
}

export interface TripRepository {
  /** Los viajes del pasajero en esas fechas (las dos incluidas), del más viejo al más nuevo (H-03). */
  attendanceOf(scope: CompanyScope, passengerId: bigint, from: string, to: string): Promise<AttendanceTripRecord[]>;
  /** El historial, del más nuevo al más viejo: por fecha y, en el mismo día, por hora de inicio. */
  list(scope: CompanyScope, filters: TripFilters): Promise<{ rows: TripSummaryRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<TripRecord | null>;
  findByClientId(scope: CompanyScope, clientId: string, tx?: Tx): Promise<TripRecord | null>;
  /** Los viajes de ese día en los que va el pasajero, del más nuevo al más viejo (F-04). */
  findForPassenger(scope: CompanyScope, passengerId: bigint, date: string): Promise<TripRecord[]>;
  /** El viaje en curso de cada recorrido que tiene uno (RN-40). */
  inProgress(scope: CompanyScope, routeIds: bigint[], tx?: Tx): Promise<Map<bigint, bigint>>;
  /**
   * Crea el viaje con su foto; va en una transacción. Los índices únicos de `in_progress_route_id` y
   * `client_id` no dejan dos en curso del mismo recorrido ni dos con el mismo `clientId`, aunque
   * lleguen a la vez (V-03): en los dos casos, TAKEN.
   */
  create(scope: CompanyScope, trip: NewTrip, tx?: Tx): Promise<bigint | 'TAKEN'>;
  /** Bloquea el viaje hasta que termine la transacción: dos lotes de marcas a la vez van de a uno. */
  lock(scope: CompanyScope, id: bigint, tx: Tx): Promise<void>;
  /** Las marcas del viaje, de la más vieja a la más nueva (RN-42). */
  marks(scope: CompanyScope, tripId: bigint, tx?: Tx): Promise<MarkRecord[]>;
  /** Guarda las marcas y deja a cada pasajero con su estado nuevo. */
  saveMarks(
    scope: CompanyScope,
    tripId: bigint,
    marks: NewMark[],
    statuses: PassengerStatusChange[],
    tx: Tx,
  ): Promise<void>;
  /** «Llegué a» o «Salí de» (V-08, V-18), y los pasajeros que cambian con eso. */
  updateStop(
    scope: CompanyScope,
    tripId: bigint,
    stopId: bigint,
    times: { arrivedAt?: Date; departedAt?: Date },
    statuses: PassengerStatusChange[],
    tx: Tx,
  ): Promise<void>;
  /** Termina o cancela: deja de estar en curso y libera el recorrido (RN-40). */
  close(
    scope: CompanyScope,
    id: bigint,
    data: { status: 'FINISHED' | 'CANCELED'; finishedAt: Date; cancellationReason: string | null },
    tx: Tx,
  ): Promise<void>;
  /**
   * De toda la base, sin empresa (solo para `closeStaleTripsJob`): los viajes en curso de una fecha
   * anterior a `before`, con la zona horaria de su empresa (RN-45).
   */
  findInProgressBefore(before: string): Promise<{ id: bigint; companyId: bigint; date: string; timeZone: string }[]>;
  /**
   * Las empresas con algún viaje en curso, por nombre (P-13). Sin empresa activa: es del administrador
   * del sistema.
   */
  companiesInProgress(companyId?: bigint): Promise<{ id: bigint; name: string }[]>;
  /** Lo cierra solo (AUTO_CLOSED) si sigue en curso. Falso si ya no lo estaba (lo cerró el conductor u otro servidor). */
  autoClose(scope: CompanyScope, id: bigint, finishedAt: Date): Promise<boolean>;
  /** Cuándo salió el primer «Está llegando» de cada uno (N-02); el que ya lo tenía queda igual. */
  markArriving(scope: CompanyScope, tripId: bigint, tripPassengerIds: bigint[], now: Date): Promise<void>;
}

export interface MarkRecord {
  id: bigint;
  tripPassengerId: bigint;
  status: MarkStatus;
  clientId: string;
  capturedAt: Date;
  correctsMarkId: bigint | null;
}

export type NewMark = Omit<MarkRecord, 'id'> & { receivedAt: Date; userId: bigint };

export interface PassengerStatusChange {
  id: bigint;
  status: TripPassengerStatus;
}

const person = { select: { id: true, firstName: true, lastName: true } } as const;

const select = {
  id: true,
  date: true,
  direction: true,
  status: true,
  clientId: true,
  startedAt: true,
  finishedAt: true,
  cancellationReason: true,
  route: { select: { id: true, name: true } },
  driver: person,
  vehicle: { select: { id: true, licensePlate: true, seats: true } },
  tripStops: {
    orderBy: { sortOrder: 'asc' },
    select: {
      id: true,
      type: true,
      stopId: true,
      destinationId: true,
      name: true,
      addressLine: true,
      lat: true,
      lng: true,
      estimatedTime: true,
      arrivedAt: true,
      departedAt: true,
    },
  },
  tripPassengers: {
    orderBy: { id: 'asc' },
    select: { id: true, homeStopId: true, destinationStopId: true, status: true, passenger: person },
  },
} as const;

type Row = NonNullable<Awaited<ReturnType<PrismaClient['trip']['findFirst']>>> & {
  route: { id: bigint; name: string };
  driver: Person;
  vehicle: { id: bigint; licensePlate: string; seats: number };
  tripStops: (Omit<TripStopRecord, 'lat' | 'lng' | 'estimatedTime'> & {
    lat: { toNumber(): number };
    lng: { toNumber(): number };
    estimatedTime: Date | null;
  })[];
  tripPassengers: (Omit<TripPassengerRecord, 'passenger'> & { passenger: Person })[];
};

const toRecord = (row: Row): TripRecord => ({
  id: row.id,
  route: row.route,
  date: fromDbDate(row.date),
  direction: row.direction,
  status: row.status,
  clientId: row.clientId,
  startedAt: row.startedAt,
  finishedAt: row.finishedAt,
  cancellationReason: row.cancellationReason,
  driver: row.driver,
  vehicle: row.vehicle,
  stops: row.tripStops.map((stop) => ({
    ...stop,
    lat: stop.lat.toNumber(),
    lng: stop.lng.toNumber(),
    estimatedTime: stop.estimatedTime && fromDbTime(stop.estimatedTime),
  })),
  passengers: row.tripPassengers,
});

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

export function createTripRepository(prisma: PrismaClient): TripRepository {
  async function attendanceOf(scope: CompanyScope, passengerId: bigint, from: string, to: string) {
    const rows = await prisma.tripPassenger.findMany({
      where: { passengerId, trip: companyWhere(scope, { date: { gte: toDbDate(from), lte: toDbDate(to) } }) },
      orderBy: [{ trip: { date: 'asc' } }, { trip: { startedAt: 'asc' } }, { trip: { id: 'asc' } }],
      select: {
        status: true,
        trip: {
          select: {
            id: true,
            date: true,
            direction: true,
            status: true,
            startedAt: true,
            route: { select: { id: true, name: true } },
          },
        },
      },
    });
    return rows.map(({ status, trip: { date, ...trip } }) => ({
      ...trip,
      date: fromDbDate(date),
      passengerStatus: status,
    }));
  }

  async function list(scope: CompanyScope, filters: TripFilters) {
    const where = companyWhere(scope, {
      ...((filters.from || filters.to) && {
        date: {
          ...(filters.from && { gte: toDbDate(filters.from) }),
          ...(filters.to && { lte: toDbDate(filters.to) }),
        },
      }),
      ...(filters.routeId && { routeId: filters.routeId }),
      ...(filters.driverId && { driverId: filters.driverId }),
      ...(filters.status && { status: filters.status }),
      ...(filters.destinationId && { tripStops: { some: { destinationId: filters.destinationId } } }),
    });
    const [rows, total] = await Promise.all([
      prisma.trip.findMany({
        where,
        orderBy: [{ date: 'desc' }, { startedAt: 'desc' }, { id: 'desc' }],
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
        select: {
          id: true,
          date: true,
          direction: true,
          status: true,
          startedAt: true,
          finishedAt: true,
          route: { select: { id: true, name: true } },
          driver: person,
          vehicle: { select: { id: true, licensePlate: true } },
          tripPassengers: { select: { status: true } },
        },
      }),
      prisma.trip.count({ where }),
    ]);
    return {
      rows: rows.map(({ tripPassengers, date, ...row }) => ({
        ...row,
        date: fromDbDate(date),
        statuses: tripPassengers.map((one) => one.status),
      })),
      total,
    };
  }

  /** Agrupa por estado: un update por estado, siempre dentro del viaje y de la empresa. */
  async function setStatuses(scope: CompanyScope, tripId: bigint, statuses: PassengerStatusChange[], tx?: Tx) {
    const byStatus = new Map<TripPassengerStatus, bigint[]>();
    for (const { id, status } of statuses) byStatus.set(status, [...(byStatus.get(status) ?? []), id]);
    for (const [status, ids] of byStatus) {
      await dbOf(prisma, tx).tripPassenger.updateMany({
        where: { id: { in: ids }, trip: companyWhere(scope, { id: tripId }) },
        data: { status },
      });
    }
  }

  async function findOne(scope: CompanyScope, where: object, tx?: Tx) {
    const row = await dbOf(prisma, tx).trip.findFirst({ where: companyWhere(scope, where), select });
    return row ? toRecord(row as unknown as Row) : null;
  }

  return {
    attendanceOf,
    list,

    findById: (scope, id, tx) => findOne(scope, { id }, tx),
    findByClientId: (scope, clientId, tx) => findOne(scope, { clientId }, tx),

    async findForPassenger(scope, passengerId, date) {
      const rows = await prisma.trip.findMany({
        where: companyWhere(scope, { date: toDbDate(date), tripPassengers: { some: { passengerId } } }),
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        select,
      });
      return rows.map((row) => toRecord(row as unknown as Row));
    },

    async inProgress(scope, routeIds, tx) {
      const rows = await dbOf(prisma, tx).trip.findMany({
        where: companyWhere(scope, { status: 'IN_PROGRESS' as const, routeId: { in: routeIds } }),
        select: { id: true, routeId: true },
      });
      return new Map(rows.map((row) => [row.routeId, row.id]));
    },

    async create(scope, trip, tx) {
      const db = dbOf(prisma, tx);
      try {
        const { id } = await db.trip.create({
          data: companyData(scope, {
            routeId: trip.routeId,
            date: toDbDate(trip.date),
            direction: trip.direction,
            status: 'IN_PROGRESS' as const,
            inProgressRouteId: trip.routeId,
            driverId: trip.driverId,
            vehicleId: trip.vehicleId,
            clientId: trip.clientId,
            startedAt: trip.startedAt,
          }),
          select: { id: true },
        });
        const stopIds: bigint[] = [];
        for (const [sortOrder, stop] of trip.stops.entries()) {
          const created = await db.tripStop.create({
            data: {
              tripId: id,
              sortOrder,
              type: stop.type,
              stopId: stop.stopId,
              destinationId: stop.destinationId,
              name: stop.name,
              addressLine: stop.addressLine,
              lat: stop.lat,
              lng: stop.lng,
              estimatedTime: stop.estimatedTime && toDbTime(stop.estimatedTime),
            },
            select: { id: true },
          });
          stopIds.push(created.id);
        }
        await db.tripPassenger.createMany({
          data: trip.passengers.map((one) => ({
            tripId: id,
            passengerId: one.passengerId,
            homeStopId: stopIds[one.homeStop]!,
            destinationStopId: stopIds[one.destinationStop]!,
            status: one.status,
          })),
        });
        return id;
      } catch (error) {
        if (isUniqueViolation(error)) return 'TAKEN';
        throw error;
      }
    },

    async lock(scope, id, tx) {
      const { companyId } = companyWhere(scope);
      await dbOf(prisma, tx).$queryRaw`SELECT id FROM trip WHERE id = ${id} AND company_id = ${companyId} FOR UPDATE`;
    },

    marks: (scope, tripId, tx) =>
      dbOf(prisma, tx).mark.findMany({
        where: { tripPassenger: { trip: companyWhere(scope, { id: tripId }) } },
        orderBy: [{ capturedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          tripPassengerId: true,
          status: true,
          clientId: true,
          capturedAt: true,
          correctsMarkId: true,
        },
      }),

    async saveMarks(scope, tripId, marks, statuses, tx) {
      const db = dbOf(prisma, tx);
      // Una por vez: una marca puede corregir a otra del mismo lote (V-06).
      for (const mark of marks) await db.mark.create({ data: mark });
      await setStatuses(scope, tripId, statuses, tx);
    },

    async updateStop(scope, tripId, stopId, times, statuses, tx) {
      await dbOf(prisma, tx).tripStop.updateMany({
        where: { id: stopId, trip: companyWhere(scope, { id: tripId }) },
        data: times,
      });
      await setStatuses(scope, tripId, statuses, tx);
    },

    async close(scope, id, data, tx) {
      await dbOf(prisma, tx).trip.updateMany({
        where: companyWhere(scope, { id }),
        data: { ...data, inProgressRouteId: null },
      });
    },

    async findInProgressBefore(before) {
      const rows = await prisma.trip.findMany({
        where: { status: 'IN_PROGRESS', date: { lt: toDbDate(before) } },
        select: { id: true, companyId: true, date: true, company: { select: { timeZone: true } } },
        orderBy: { id: 'asc' },
      });
      return rows.map((row) => ({
        id: row.id,
        companyId: row.companyId,
        date: fromDbDate(row.date),
        timeZone: row.company.timeZone,
      }));
    },

    companiesInProgress: (companyId) =>
      prisma.company.findMany({
        where: { ...(companyId !== undefined && { id: companyId }), trips: { some: { status: 'IN_PROGRESS' } } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),

    async autoClose(scope, id, finishedAt) {
      const { count } = await prisma.trip.updateMany({
        where: companyWhere(scope, { id, status: 'IN_PROGRESS' as const }),
        data: { status: 'AUTO_CLOSED', finishedAt, inProgressRouteId: null },
      });
      return count > 0;
    },

    async markArriving(scope, tripId, tripPassengerIds, now) {
      await prisma.tripPassenger.updateMany({
        where: { id: { in: tripPassengerIds }, tripId, arrivingNotifiedAt: null, trip: companyWhere(scope) },
        data: { arrivingNotifiedAt: now },
      });
    },
  };
}
