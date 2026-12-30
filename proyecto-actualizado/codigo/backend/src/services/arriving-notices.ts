import { distanceMeters } from '../lib/places';
import type { LocationRecord } from '../repositories/location.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { NotificationPreferenceRepository } from '../repositories/notification-preference.repository';
import type { NotificationRepository } from '../repositories/notification.repository';
import type { TripRecord, TripRepository } from '../repositories/trip.repository';
import type { NotificationService } from './notification.service';
import type { ParameterService } from './parameter.service';
import { inWindow } from './tracking.service';

/** Distancia de respaldo de «llegando», si no se puede estimar el tiempo (RN-51). */
export const ARRIVING_FALLBACK_METERS = 200;
/** Más despacio que esto (parado en un semáforo, o sin dato del GPS) no se estima el tiempo. */
export const MIN_SPEED_KMH = 5;

export const arrivingTexts = {
  minutes: (minutes: number) =>
    minutes <= 1 ? 'Está llegando, en un minuto o menos' : `Está llegando, en unos ${minutes} minutos`,
  near: 'Está llegando',
};

/**
 * Cuántos minutos faltan, en línea recta y a la velocidad del GPS. Se estima con cada punto, sin
 * pedirle nada al proveedor de calles (que se usa solo cuando la familia mira el viaje, F-07). Null si
 * el micro va casi parado o el GPS no dice la velocidad.
 */
export function minutesAway(meters: number, speedKmh: number | null): number | null {
  if (speedKmh === null || speedKmh < MIN_SPEED_KMH) return null;
  return Math.round(meters / ((speedKmh * 1000) / 60));
}

/**
 * «Está llegando» (N-02, RN-51): con cada posición nueva, a la familia de cada pasajero que espera el
 * micro en su casa (en la ida, para subir; en la vuelta, arriba desde «Salí de» su destino). A cada
 * persona le llega una vez por pasajero y viaje, cuando lo que falta llega a sus minutos (5 por
 * defecto). Si no se puede estimar, cuando el micro está a menos de la distancia de respaldo.
 */
export interface ArrivingNotices {
  check(scope: CompanyScope, trip: TripRecord, at: LocationRecord): Promise<void>;
}

export function createArrivingNotices(deps: {
  familyMembers: FamilyMemberRepository;
  notifications: NotificationRepository;
  notificationPreferences: NotificationPreferenceRepository;
  trips: TripRepository;
  parameters: ParameterService;
  notifier: NotificationService;
  clock: () => Date;
}): ArrivingNotices {
  const { familyMembers, notifications, notificationPreferences, trips, parameters, notifier } = deps;

  return {
    async check(scope, trip, at) {
      const waiting = trip.passengers.filter((one) =>
        trip.direction === 'OUTBOUND' ? one.status === 'PENDING' : inWindow(trip, one),
      );
      if (waiting.length === 0) return;
      const family = await familyMembers.listActive(
        scope,
        waiting.map((one) => one.passenger.id),
      );
      const sent = new Set(
        (await notifications.sentTo(scope, trip.id, 'ARRIVING')).map((one) => `${one.passengerId}:${one.userId}`),
      );
      const minutesOf = await notificationPreferences.arrivingMinutes([...new Set(family.map((one) => one.userId))]);
      const fallback = await parameters.getNonNegativeInteger('arriving_fallback_meters', ARRIVING_FALLBACK_METERS);
      const notified: bigint[] = [];
      for (const one of waiting) {
        const passengerId = one.passenger.id;
        const meters = distanceMeters(
          at,
          trip.stops.find((stop) => stop.id === one.homeStopId)!,
        );
        const minutes = minutesAway(meters, at.speed);
        const userIds = family
          .filter((member) => member.passengerId === passengerId && !sent.has(`${passengerId}:${member.userId}`))
          .map((member) => member.userId)
          .filter((userId) => (minutes === null ? meters <= fallback : minutes <= minutesOf.get(userId)!));
        if (userIds.length === 0) continue;
        notified.push(one.id);
        await notifier.notify(scope, {
          type: 'ARRIVING',
          userIds,
          title: minutes === null ? arrivingTexts.near : arrivingTexts.minutes(minutes),
          body: `${one.passenger.firstName} · ${trip.route.name}`,
          passengerId,
          tripId: trip.id,
          data: { tripId: trip.id.toString(), passengerId: passengerId.toString() },
        });
      }
      if (notified.length > 0) await trips.markArriving(scope, trip.id, notified, deps.clock());
    },
  };
}
