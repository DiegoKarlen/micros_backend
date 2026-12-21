import type { Tracking, TrackingTimelineItem } from '@micros/shared';
import type { Clock } from '../lib/clock';
import type { Point, RouteDistances } from '../lib/route-distances';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { LocationRepository } from '../repositories/location.repository';
import type { MarkRecord, TripPassengerRecord, TripRecord, TripRepository } from '../repositories/trip.repository';
import type { UserRepository } from '../repositories/user.repository';
import type { FamilyAccess } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteEditor } from './route-editor';

export interface TrackingService {
  /** Lo que ve la familia de su hijo hoy: frase, ventana, posición, línea de tiempo, conductor y vehículo. */
  passenger(access: Access, passengerId: bigint): Promise<Tracking>;
}

type One = TripPassengerRecord;

/**
 * Ventana de seguimiento (RN-50). Ida: desde que sale hasta que llega a su destino (mientras está por
 * subir o arriba). Vuelta: desde «Salí de [su destino]» hasta que baja.
 */
export function inWindow(trip: TripRecord, one: One): boolean {
  if (trip.status !== 'IN_PROGRESS') return false;
  if (trip.direction === 'OUTBOUND') return one.status === 'PENDING' || one.status === 'BOARDED';
  const destination = trip.stops.find((stop) => stop.id === one.destinationStopId)!;
  return destination.departedAt !== null && one.status === 'BOARDED';
}

/** Cuánto tiempo se reusa la cuenta de «cuánto falta» de un viaje, para no pedirle al proveedor en cada consulta. */
export const REMAINING_CACHE_MS = 30_000;

/** Si a una casa todavía le falta que pase el micro: alguien espera subir (ida) o bajar (vuelta). */
const waitingAt = (trip: TripRecord, stopId: bigint) => {
  const waiting: One['status'][] = trip.direction === 'OUTBOUND' ? ['PENDING'] : ['PENDING', 'BOARDED'];
  return trip.passengers.some((other) => other.homeStopId === stopId && waiting.includes(other.status));
};

/** Si el micro ya pasó por esa parada: una casa, cuando nadie espera ahí; un destino, con «Llegué a» o «Salí de». */
const passedStop = (trip: TripRecord, stop: TripRecord['stops'][number]) =>
  stop.type === 'DESTINATION'
    ? (trip.direction === 'OUTBOUND' ? stop.arrivedAt : stop.departedAt) !== null
    : !waitingAt(trip, stop.id);

/**
 * Hasta dónde se cuenta lo que falta (F-07): en la ida, antes de subir, hasta su parada; arriba, hasta
 * su destino. En la vuelta, hasta su casa. Desde la última parada que hizo el micro, pasa por las que
 * todavía tienen algo que hacer antes de esa: alguien que sube o baja, o un destino sin hacer.
 */
export function remainingRoute(
  trip: TripRecord,
  one: One,
  from: Point,
): { to: 'HOME' | 'DESTINATION'; points: Point[] } {
  const outbound = trip.direction === 'OUTBOUND';
  const to = outbound && one.status === 'BOARDED' ? 'DESTINATION' : 'HOME';
  const index = trip.stops.findIndex((stop) => stop.id === (to === 'HOME' ? one.homeStopId : one.destinationStopId));
  const at = (stop: TripRecord['stops'][number], statuses: One['status'][]) =>
    trip.passengers.some((other) => other.homeStopId === stop.id && statuses.includes(other.status));
  const done = (stop: TripRecord['stops'][number]) => (outbound ? stop.arrivedAt : stop.departedAt) !== null;
  // Hecha: un destino con «Llegué a» o «Salí de»; una casa donde ya marcó a alguien.
  const reached = (stop: TripRecord['stops'][number]) =>
    stop.type === 'DESTINATION' ? done(stop) : at(stop, outbound ? ['BOARDED', 'NO_SHOW'] : ['DROPPED_OFF']);
  // Por hacer: un destino sin hacer; una casa donde alguien espera subir (ida) o va arriba para bajar (vuelta).
  const pending = (stop: TripRecord['stops'][number]) =>
    stop.type === 'DESTINATION' ? !done(stop) : at(stop, [outbound ? 'PENDING' : 'BOARDED']);
  const before = trip.stops.slice(0, index);
  const last = before.map(reached).lastIndexOf(true);
  const stops = [...before.slice(last + 1).filter(pending), trip.stops[index]!];
  return { to, points: [from, ...stops].map(({ lat, lng }) => ({ lat, lng })) };
}

/** «llega en unos 8 minutos». */
const arrivesIn = (minutes: number) =>
  minutes <= 1 ? 'llega en un minuto o menos' : `llega en unos ${minutes} minutos`;

/** La frase grande de la familia (F-04). */
export function phraseOf(trip: TripRecord, one: One, minutes?: number): string {
  const name = one.passenger.firstName;
  const destination = trip.stops.find((stop) => stop.id === one.destinationStopId)!.name;
  const outbound = trip.direction === 'OUTBOUND';
  switch (one.status) {
    case 'NOT_RIDING':
      return `Hoy ${name} no viaja.`;
    case 'NO_SHOW':
      return `${name} no estaba en la parada.`;
    case 'DROPPED_OFF':
      return outbound ? `${name} llegó a ${destination}.` : `${name} bajó.`;
    case 'BOARDED':
      if (outbound) return `${name} subió.`;
      return inWindow(trip, one) ? `${name} va camino a casa.` : `${name} subió en ${destination}.`;
    default:
      if (trip.status !== 'IN_PROGRESS') return `${name} quedó sin marcar en este viaje.`;
      if (!outbound) return `El micro todavía no salió de ${destination}.`;
      return minutes === undefined
        ? `El micro va a buscar a ${name}.`
        : `El micro va a buscar a ${name} · ${arrivesIn(minutes)}.`;
  }
}

/**
 * La línea de tiempo (F-08): la salida, su parada y su destino con hora estimada y real, y las paradas
 * de otros pasajeros agrupadas, sin nombres ni direcciones (RN-26).
 */
export function timelineOf(trip: TripRecord, one: One, marks: MarkRecord[]): TrackingTimelineItem[] {
  const outbound = trip.direction === 'OUTBOUND';
  // Su marca en su parada: en la ida, Subió o No está (las únicas que hay); en la vuelta, Bajó. La última vale.
  const homeMarks = marks.filter(
    (mark) => mark.tripPassengerId === one.id && (outbound || mark.status === 'DROPPED_OFF'),
  );
  const homePassedAt = homeMarks.at(-1)?.capturedAt ?? null;
  const items: TrackingTimelineItem[] = [{ type: 'START', startedAt: trip.startedAt.toISOString() }];
  for (const stop of trip.stops) {
    const place = {
      name: stop.name,
      addressLine: stop.addressLine,
      lat: stop.lat,
      lng: stop.lng,
      estimatedTime: stop.estimatedTime,
    };
    if (stop.id === one.homeStopId) {
      items.push({ type: 'HOME', ...place, passedAt: homePassedAt?.toISOString() ?? null });
      continue;
    }
    const doneAt = outbound ? stop.arrivedAt : stop.departedAt;
    if (stop.id === one.destinationStopId) {
      items.push({ type: 'DESTINATION', ...place, passedAt: doneAt?.toISOString() ?? null });
      continue;
    }
    const passed = passedStop(trip, stop);
    const last = items.at(-1)!;
    if (last.type === 'OTHER_STOPS') {
      last.count++;
      last.passed += passed ? 1 : 0;
    } else {
      items.push({ type: 'OTHER_STOPS', count: 1, passed: passed ? 1 : 0 });
    }
  }
  return items;
}

/** TrackingService (doc 8, módulo 13): la vista de la familia de un viaje. */
export function createTrackingService(deps: {
  familyAccess: FamilyAccess;
  familyMembers: FamilyMemberRepository;
  trips: TripRepository;
  locations: LocationRepository;
  users: UserRepository;
  routeEditor: RouteEditor;
  distances: RouteDistances;
  clock: Clock;
}): TrackingService {
  const { familyAccess, familyMembers, trips, locations, users, routeEditor, distances, clock } = deps;
  /**
   * La última cuenta de cada viaje y pasajero: se reusa 30 s mientras las paradas por hacer sean las
   * mismas, aunque el micro se haya movido, para no pedirle al proveedor con cada punto del GPS.
   */
  const cache = new Map<string, { key: string; until: number; meters: number; minutes: number }>();

  async function remainingOf(trip: TripRecord, one: One, from: Point) {
    const { to, points } = remainingRoute(trip, one, from);
    const id = `${trip.id}:${one.id}`;
    const key = JSON.stringify(points.slice(1));
    const now = clock().getTime();
    const cached = cache.get(id);
    if (cached && cached.key === key && cached.until > now)
      return { to, meters: cached.meters, minutes: cached.minutes };
    // Lo vencido se va, así el mapa no crece con los viajes de días anteriores.
    for (const [other, entry] of cache) if (entry.until <= now) cache.delete(other);
    const legs = await distances.legs(points);
    const meters = Math.round(legs.reduce((sum, leg) => sum + leg.meters, 0));
    const minutes = Math.round(legs.reduce((sum, leg) => sum + leg.seconds, 0) / 60);
    cache.set(id, { key, until: now + REMAINING_CACHE_MS, meters, minutes });
    return { to, meters, minutes };
  }

  return {
    async passenger(access, passengerId) {
      const { passenger } = await familyAccess.passenger(access, passengerId);
      const scope = companyScopeOf(access);
      const date = await routeEditor.todayIn(scope);
      const today = await trips.findForPassenger(scope, passengerId, date);
      const trip = today.find((one) => one.status === 'IN_PROGRESS') ?? today[0];
      const base = { passenger: { id: passenger.id.toString(), firstName: passenger.firstName }, date };
      if (!trip) return { ...base, phrase: `Hoy ${passenger.firstName} todavía no tiene viaje.`, trip: null };

      const one = trip.passengers.find((item) => item.passenger.id === passengerId)!;
      // Con hermanos en el mismo viaje, la ventana sigue abierta hasta el último (RN-50).
      const mine = new Set((await familyMembers.activeLinks(scope, access.userId)).map((link) => link.passengerId));
      const open = trip.passengers.some((item) => mine.has(item.passenger.id) && inWindow(trip, item));
      const point = open ? (await locations.latest(scope, [trip.id])).get(trip.id) : undefined;
      const driver = (await users.findById(trip.driver.id))!;
      // Cuánto falta, solo dentro de su propia ventana y con una posición (F-07).
      const remaining = point && inWindow(trip, one) ? await remainingOf(trip, one, point) : null;
      return {
        ...base,
        phrase: phraseOf(trip, one, remaining?.minutes),
        trip: {
          id: trip.id.toString(),
          direction: trip.direction,
          status: trip.status,
          passengerStatus: one.status,
          inWindow: open,
          driver: { firstName: driver.firstName, lastName: driver.lastName, phone: driver.phone },
          vehicle: { licensePlate: trip.vehicle.licensePlate },
          position: point
            ? {
                lat: point.lat,
                lng: point.lng,
                speed: point.speed,
                heading: point.heading,
                capturedAt: point.capturedAt.toISOString(),
              }
            : null,
          remaining,
          timeline: timelineOf(trip, one, await trips.marks(scope, trip.id)),
        },
      };
    },
  };
}
