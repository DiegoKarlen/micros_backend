import type { StartTripRequest, TodayTrips, Trip } from '@micros/shared';
import { AppError, notFound } from '../lib/errors';
import { weekdayOf } from '../lib/dates';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions } from '../repositories/transaction';
import type { NewTrip, TripRecord, TripRepository } from '../repositories/trip.repository';
import type { DayPlanService } from './day-plan.service';
import { companyScopeOf, type Access } from './permission.service';
import { isAdmin } from './family-access';
import { person, type RouteEditor } from './route-editor';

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
}

export const toTripDto = (trip: TripRecord): Trip => ({
  id: trip.id.toString(),
  route: { id: trip.route.id.toString(), name: trip.route.name },
  direction: trip.direction,
  date: trip.date,
  status: trip.status,
  startedAt: trip.startedAt.toISOString(),
  finishedAt: trip.finishedAt?.toISOString() ?? null,
  vehicle: { ...trip.vehicle, id: trip.vehicle.id.toString() },
  driver: person(trip.driver),
  stops: trip.stops.map((stop) => ({
    id: stop.id.toString(),
    type: stop.type,
    name: stop.name,
    addressLine: stop.addressLine,
    lat: stop.lat,
    lng: stop.lng,
    estimatedTime: stop.estimatedTime,
    arrivedAt: stop.arrivedAt?.toISOString() ?? null,
    departedAt: stop.departedAt?.toISOString() ?? null,
  })),
  passengers: trip.passengers.map((one) => ({
    id: one.id.toString(),
    passenger: person(one.passenger),
    homeStopId: one.homeStopId.toString(),
    destinationStopId: one.destinationStopId.toString(),
    status: one.status,
  })),
});

export function createTripService(deps: {
  routes: RouteRepository;
  trips: TripRepository;
  transactions: Transactions;
  routeEditor: RouteEditor;
  dayPlans: DayPlanService;
  clock: () => Date;
}): TripService {
  const { routes, trips, transactions, routeEditor, dayPlans, clock } = deps;

  /** Lo ve la empresa; el conductor, solo los suyos. Lo demás, 404 (RN-08). */
  async function find(access: Access, id: bigint): Promise<TripRecord> {
    const trip = await trips.findById(companyScopeOf(access), id);
    if (!trip || (!isAdmin(access) && trip.driver.id !== access.userId)) throw notFound();
    return trip;
  }

  /** Quién va y quién no ese día, contando a cada uno una vez (en su casa). */
  const countsOf = (points: Awaited<ReturnType<DayPlanService['getDay']>>['points']) => {
    const people = points.filter((point) => point.type === 'STOP').flatMap((point) => point.passengers);
    const notRiding = people.filter((one) => one.absent).length;
    return { passengers: people.length - notRiding, notRiding };
  };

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
      return { trip: toTripDto((await trips.findById(scope, created))!), created: true };
    },

    get: async (access, id) => toTripDto(await find(access, id)),
  };
}
