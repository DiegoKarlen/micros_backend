import type { Tracking, TrackingTimelineItem } from '@micros/shared';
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

/** La frase grande de la familia (F-04). */
export function phraseOf(trip: TripRecord, one: One): string {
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
      return outbound ? `El micro va a buscar a ${name}.` : `El micro todavía no salió de ${destination}.`;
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
    // Una casa ajena ya pasó si nadie sigue esperando ahí: en la ida, que suba; en la vuelta, que
    // baje (también quien todavía no subió en su destino).
    const waiting: One['status'][] = outbound ? ['PENDING'] : ['PENDING', 'BOARDED'];
    const passed =
      stop.type === 'DESTINATION'
        ? doneAt !== null
        : !trip.passengers.some((other) => other.homeStopId === stop.id && waiting.includes(other.status));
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
}): TrackingService {
  const { familyAccess, familyMembers, trips, locations, users, routeEditor } = deps;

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
      return {
        ...base,
        phrase: phraseOf(trip, one),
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
          timeline: timelineOf(trip, one, await trips.marks(scope, trip.id)),
        },
      };
    },
  };
}
