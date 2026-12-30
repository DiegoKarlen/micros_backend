import type {
  AdminFleet,
  AdminFleetQuery,
  CancelTripRequest,
  Fleet,
  ListTripsQuery,
  StartTripRequest,
  TodayTrips,
  Trip,
  TripList,
  TripPending,
} from '@micros/shared';
import type { TripNotices } from './trip-notices';
import { AppError, notFound } from '../lib/errors';
import { addDays, dateInZone, weekdayOf } from '../lib/dates';
import type { CompanyScope } from '../repositories/company-scope';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions } from '../repositories/transaction';
import type { NewTrip, TripRecord, TripRepository, TripSummaryRecord } from '../repositories/trip.repository';
import type { LocationRepository } from '../repositories/location.repository';
import { isAdmin } from './family-access';
import type { DayPlanService } from './day-plan.service';
import type { LiveTripService } from './live-trip.service';
import { companyScopeOf, type Access } from './permission.service';
import { person, type RouteEditor } from './route-editor';
import { closedError, findTrip, toTripDto } from './trip-access';

export const tripMessages = {
  notToday: 'Este recorrido no sale hoy.',
  notActive: 'Este recorrido no está activo. Pedile a la empresa que lo active.',
  noVehicle: 'Este recorrido no tiene vehículo. Pedile a la empresa que le asigne uno.',
  inProgress: 'Este recorrido ya tiene un viaje en curso. Seguí ese viaje.',
  clientIdTaken: 'No pudimos iniciar el viaje. Probá de nuevo.',
};

/** TripService (doc 8, módulo 12): los viajes de hoy, iniciar uno y verlo. */
export interface TripService {
  today(access: Access): Promise<TodayTrips>;
  /** Inicia el viaje. `created` es falso si ese `clientId` ya lo había iniciado (V-03, V-13). */
  start(access: Access, input: StartTripRequest): Promise<{ trip: Trip; created: boolean }>;
  get(access: Access, id: bigint): Promise<Trip>;
  /** El historial con filtros (V-16, H-07). El conductor ve solo los suyos; la empresa, todos. */
  list(access: Access, query: ListTripsQuery): Promise<TripList>;
  /** La flota en vivo: los viajes en curso de la empresa, con su progreso y su última posición (E-10). */
  fleet(access: Access): Promise<Fleet>;
  /** Los viajes en curso de todas las empresas, o de una, por empresa (P-13). */
  fleetForSystemAdmin(query: AdminFleetQuery): Promise<AdminFleet>;
  /** Lo que quedó sin marcar, para la confirmación de terminar (V-09, RN-44, RN-47). */
  pending(access: Access, id: bigint): Promise<TripPending>;
  /** Termina el viaje. Si ya estaba terminado, lo deja como está (V-09). */
  finish(access: Access, id: bigint): Promise<Trip>;
  /** Cancela el viaje, con motivo opcional. Si ya estaba cancelado, lo deja como está (V-10). */
  cancel(access: Access, id: bigint, input: CancelTripRequest): Promise<Trip>;
  /**
   * `closeStaleTripsJob`: cierra solos los viajes que quedaron en curso de un día anterior, en la zona
   * horaria de su empresa (RN-45). Se puede correr dos veces: la segunda no encuentra nada.
   */
  closeStale(): Promise<{ closed: number }>;
}

/** Más viajes a la vez de los que tiene en curso cualquier empresa. */
const FLEET_MAX = 1000;

const toSummaryDto = (trip: TripSummaryRecord): TripList['data'][number] => {
  const count = (...statuses: TripSummaryRecord['statuses']) =>
    trip.statuses.filter((status) => statuses.includes(status)).length;
  return {
    id: trip.id.toString(),
    route: { id: trip.route.id.toString(), name: trip.route.name },
    direction: trip.direction,
    date: trip.date,
    status: trip.status,
    startedAt: trip.startedAt.toISOString(),
    finishedAt: trip.finishedAt?.toISOString() ?? null,
    driver: person(trip.driver),
    vehicle: { id: trip.vehicle.id.toString(), licensePlate: trip.vehicle.licensePlate },
    passengers: {
      boarded: count('BOARDED', 'DROPPED_OFF'),
      noShow: count('NO_SHOW'),
      notRiding: count('NOT_RIDING'),
      unmarked: count('PENDING'),
    },
  };
};

/** Lo que falta marcar: en la ida, quien no tiene Subió o No está, y los destinos sin «Llegué»; en la vuelta,
 * quien no tiene marca en su destino o no bajó, y los destinos sin «Salí de» (RN-44, RN-47). */
export function pendingOf(trip: TripRecord): TripPending {
  const order = new Map(trip.stops.map((stop, index) => [stop.id, index]));
  const stopOf = (id: bigint) => trip.stops[order.get(id)!]!;
  const outbound = trip.direction === 'OUTBOUND';
  type Missing = { one: TripRecord['passengers'][number]; stopId: bigint; missing: 'BOARDING' | 'DROP_OFF' };
  const passengers = trip.passengers.flatMap((one): Missing[] => {
    if (one.status === 'PENDING') {
      return [{ one, stopId: outbound ? one.homeStopId : one.destinationStopId, missing: 'BOARDING' }];
    }
    if (one.status === 'BOARDED' && !outbound) return [{ one, stopId: one.homeStopId, missing: 'DROP_OFF' }];
    return [];
  });
  const destinations = trip.stops.filter(
    (stop) =>
      stop.type === 'DESTINATION' &&
      (outbound ? stop.arrivedAt : stop.departedAt) === null &&
      trip.passengers.some(
        (one) =>
          one.destinationStopId === stop.id &&
          (outbound ? one.status === 'BOARDED' : ['PENDING', 'BOARDED'].includes(one.status)),
      ),
  );
  return {
    passengers: passengers
      .sort((a, b) => order.get(a.stopId)! - order.get(b.stopId)!)
      .map(({ one, stopId, missing }) => ({
        id: one.id.toString(),
        passenger: person(one.passenger),
        stop: { id: stopId.toString(), name: stopOf(stopId).name },
        missing,
      })),
    destinations: destinations.map((stop) => ({ id: stop.id.toString(), name: stop.name })),
  };
}

export function createTripService(deps: {
  routes: RouteRepository;
  trips: TripRepository;
  locations: LocationRepository;
  transactions: Transactions;
  routeEditor: RouteEditor;
  dayPlans: DayPlanService;
  tripNotices: TripNotices;
  live: LiveTripService;
  clock: () => Date;
}): TripService {
  const { routes, trips, locations, transactions, routeEditor, dayPlans, tripNotices, live, clock } = deps;

  /** Quién va y quién no ese día, contando a cada uno una vez (en su casa). */
  const countsOf = (points: Awaited<ReturnType<DayPlanService['getDay']>>['points']) => {
    const people = points.filter((point) => point.type === 'STOP').flatMap((point) => point.passengers);
    const notRiding = people.filter((one) => one.absent).length;
    return { passengers: people.length - notRiding, notRiding };
  };

  /** Los viajes en curso de una empresa, del más nuevo al más viejo, con su última posición (E-10, P-13). */
  async function fleetOf(scope: CompanyScope) {
    const { rows } = await trips.list(scope, { status: 'IN_PROGRESS', page: 1, pageSize: FLEET_MAX });
    const positions = await locations.latest(
      scope,
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const point = positions.get(row.id);
      return {
        ...toSummaryDto(row),
        position: point
          ? {
              lat: point.lat,
              lng: point.lng,
              speed: point.speed,
              heading: point.heading,
              capturedAt: point.capturedAt.toISOString(),
            }
          : null,
      };
    });
  }

  /** Termina o cancela. Repetirlo (la cola sin señal) no cambia nada; pasar de uno a otro, 409. */
  async function close(access: Access, id: bigint, status: 'FINISHED' | 'CANCELED', reason: string | null) {
    const scope = companyScopeOf(access);
    const closed = await transactions.run(async (tx) => {
      await trips.lock(scope, id, tx);
      const trip = await findTrip(trips, access, id, { tx });
      if (trip.status === status) return false;
      if (trip.status !== 'IN_PROGRESS') throw closedError(trip);
      await trips.close(scope, id, { status, finishedAt: clock(), cancellationReason: reason }, tx);
      return true;
    });
    if (closed) await live.tripChanged(scope, id);
    return toTripDto((await trips.findById(scope, id))!);
  }

  return {
    async today(access) {
      const scope = companyScopeOf(access);
      const date = await routeEditor.todayIn(scope);
      const { data } = await routes.list(scope, {
        status: 'ACTIVE',
        driverId: access.userId,
        weekday: weekdayOf(date),
        page: 1,
        pageSize: 1000,
      });
      const running = await trips.inProgress(
        scope,
        data.map((route) => route.id),
      );
      const rows = [];
      for (const route of data) {
        const day = await dayPlans.getDay(access, route.id, date);
        rows.push({
          route: {
            id: route.id.toString(),
            name: route.name,
            direction: route.direction,
            departureTime: route.departureTime,
          },
          ...countsOf(day.points),
          tripId: running.get(route.id)?.toString() ?? null,
        });
      }
      return { date, data: rows };
    },

    async start(access, { routeId: rawRouteId, clientId }) {
      const scope = companyScopeOf(access);
      const routeId = BigInt(rawRouteId);
      /** El mismo pedido otra vez (sin señal, el celular lo repite): el mismo viaje (V-03, V-13). */
      const repeated = (trip: TripRecord) => {
        if (trip.route.id !== routeId || trip.driver.id !== access.userId) {
          throw new AppError(409, 'CLIENT_ID_TAKEN', tripMessages.clientIdTaken);
        }
        return { trip: toTripDto(trip), created: false };
      };
      const again = await trips.findByClientId(scope, clientId);
      if (again) return repeated(again);
      const route = await routeEditor.find(access, routeId);
      // Solo el conductor del recorrido lo hace, aunque además sea administrador (V-01).
      if (route.driver?.id !== access.userId) throw notFound();
      if (route.status !== 'ACTIVE') throw new AppError(409, 'ROUTE_NOT_ACTIVE', tripMessages.notActive);
      if (!route.vehicle) throw new AppError(409, 'ROUTE_INCOMPLETE', tripMessages.noVehicle);
      const date = await routeEditor.todayIn(scope);
      // RN-40: solo un recorrido que sale hoy, en la zona horaria de la empresa.
      if (!route.weekdays.includes(weekdayOf(date))) throw new AppError(409, 'NOT_TODAY', tripMessages.notToday);
      const day = await dayPlans.getDay(access, routeId, date);
      // RN-41: la foto del día. Después, un cambio del recorrido no toca este viaje.
      const stops = day.points.map((point) => ({
        type: point.type === 'STOP' ? ('ADDRESS' as const) : ('DESTINATION' as const),
        stopId: point.type === 'STOP' && point.id ? BigInt(point.id) : null,
        destinationId: point.type === 'DESTINATION' ? BigInt(point.id!) : null,
        name: point.name,
        addressLine: point.addressLine,
        lat: point.lat,
        lng: point.lng,
        estimatedTime: point.estimatedTime,
      }));
      const where = (type: 'STOP' | 'DESTINATION', passengerId: string) =>
        day.points.findIndex((point) => point.type === type && point.passengers.some((p) => p.id === passengerId));
      const passengers: NewTrip['passengers'] = day.points
        .filter((point) => point.type === 'STOP')
        .flatMap((point) => point.passengers)
        .map((one) => ({
          passengerId: BigInt(one.id),
          homeStop: where('STOP', one.id),
          destinationStop: where('DESTINATION', one.id),
          // Quien avisó que no viaja queda «No viaja» (V-02).
          status: one.absent ? 'NOT_RIDING' : 'PENDING',
        }));
      const created = await transactions.run((tx) =>
        trips.create(
          scope,
          {
            routeId,
            date,
            direction: route.direction,
            driverId: access.userId,
            vehicleId: route.vehicle!.id,
            clientId,
            startedAt: clock(),
            stops,
            passengers,
          },
          tx,
        ),
      );
      if (created === 'TAKEN') {
        // Otro lo inició recién: el mismo pedido dos veces a la vez, o un viaje en curso (V-03).
        const other = await trips.findByClientId(scope, clientId);
        if (other) return repeated(other);
        throw new AppError(409, 'TRIP_IN_PROGRESS', tripMessages.inProgress);
      }
      const trip = (await trips.findById(scope, created))!;
      await tripNotices.started(scope, trip);
      await live.tripStarted(scope, created);
      return { trip: toTripDto(trip), created: true };
    },

    get: async (access, id) => toTripDto(await findTrip(trips, access, id)),

    async list(access, query) {
      const id = (value: string | undefined) => (value === undefined ? undefined : BigInt(value));
      const { rows, total } = await trips.list(companyScopeOf(access), {
        ...query,
        routeId: id(query.routeId),
        destinationId: id(query.destinationId),
        // El conductor, solo los que hizo él (V-16).
        driverId: isAdmin(access) ? id(query.driverId) : access.userId,
      });
      return { data: rows.map(toSummaryDto), total };
    },

    fleet: async (access) => ({ data: await fleetOf(companyScopeOf(access)) }),

    async fleetForSystemAdmin({ companyId }) {
      const companies = await trips.companiesInProgress(companyId === undefined ? undefined : BigInt(companyId));
      const data = [];
      for (const company of companies) {
        for (const trip of await fleetOf({ companyId: company.id })) {
          data.push({ ...trip, company: { id: company.id.toString(), name: company.name } });
        }
      }
      return { data };
    },

    pending: async (access, id) => pendingOf(await findTrip(trips, access, id, { driverOnly: true })),

    finish: (access, id) => close(access, id, 'FINISHED', null),

    cancel: (access, id, { reason }) => close(access, id, 'CANCELED', reason || null),

    async closeStale() {
      const now = clock();
      // Ninguna zona va más de un día adelantada de UTC: se piden los de antes de mañana en UTC y
      // después se mira cada uno en el día de su empresa (RNF-19).
      const candidates = await trips.findInProgressBefore(addDays(dateInZone(now, 'UTC'), 1));
      let closed = 0;
      for (const trip of candidates) {
        if (trip.date >= dateInZone(now, trip.timeZone)) continue;
        const scope = { companyId: trip.companyId };
        if (!(await trips.autoClose(scope, trip.id, now))) continue;
        await live.tripChanged(scope, trip.id);
        closed++;
      }
      return { closed };
    },
  };
}
