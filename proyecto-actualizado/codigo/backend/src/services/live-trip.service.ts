import { realtimeEvents } from '@micros/shared';
import type { Logger } from '../lib/logger';
import type { Realtime } from '../lib/realtime';
import type { CompanyScope } from '../repositories/company-scope';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { LocationRepository } from '../repositories/location.repository';
import type { TripRecord, TripRepository } from '../repositories/trip.repository';
import { inWindow } from './tracking.service';

/** Qué le pasó al viaje: empezó, cambió algo (una marca, «Llegué a», «Salí de») o se cerró. */
export type TripChange = 'STARTED' | 'UPDATED' | 'CLOSED';

export interface LiveTripService {
  /** Avisa a la flota de la empresa y a las familias del viaje que cambió (E-10, F-04). */
  tripChanged(scope: CompanyScope, tripId: bigint, change: TripChange): Promise<void>;
  /** Manda el último punto del GPS a la flota y a las familias que están en su ventana (E-10, F-05, RN-50). */
  locationSaved(scope: CompanyScope, tripId: bigint): Promise<void>;
}

/**
 * LiveTripService (doc 8, «Tiempo real»): qué evento va a qué sala. A las familias les va solo lo de
 * sus hijos (RN-26) y la posición, solo dentro de su ventana (RN-50), decidido acá con cada punto.
 * Nunca hace fallar lo que la llamó: un error queda en el log.
 */
export function createLiveTripService(deps: {
  trips: TripRepository;
  locations: LocationRepository;
  familyMembers: FamilyMemberRepository;
  realtime: Realtime;
  logger: Logger;
}): LiveTripService {
  const { trips, locations, familyMembers, realtime, logger } = deps;

  /** Cada familiar de los pasajeros del viaje, con sus hijos que van en él. */
  async function familiesOf(scope: CompanyScope, trip: TripRecord) {
    const links = await familyMembers.listActive(
      scope,
      trip.passengers.map((one) => one.passenger.id),
    );
    const families = new Map<bigint, TripRecord['passengers']>();
    for (const link of links) {
      const kids = families.get(link.userId) ?? [];
      kids.push(trip.passengers.find((one) => one.passenger.id === link.passengerId)!);
      families.set(link.userId, kids);
    }
    return families;
  }

  const ids = (kids: TripRecord['passengers']) => kids.map((one) => one.passenger.id.toString());

  async function safely(what: string, tripId: bigint, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      logger.error({ err: error, tripId: tripId.toString() }, `realtime ${what} failed`);
    }
  }

  return {
    tripChanged: (scope, tripId, change) =>
      safely('trip change', tripId, async () => {
        const trip = (await trips.findById(scope, tripId))!;
        const tripIdText = trip.id.toString();
        if (change !== 'UPDATED') {
          const event = change === 'STARTED' ? realtimeEvents.tripStarted : realtimeEvents.tripFinished;
          realtime.toCompany(scope.companyId, event, { tripId: tripIdText, status: trip.status });
        }
        for (const [userId, kids] of await familiesOf(scope, trip)) {
          realtime.toUsers([userId], realtimeEvents.trackingStatus, { tripId: tripIdText, passengerIds: ids(kids) });
        }
      }),

    locationSaved: (scope, tripId) =>
      safely('location', tripId, async () => {
        const trip = (await trips.findById(scope, tripId))!;
        // Los puntos atrasados de un viaje que ya terminó no se muestran en vivo.
        if (trip.status !== 'IN_PROGRESS') return;
        const point = (await locations.latest(scope, [trip.id])).get(trip.id)!;
        const position = {
          lat: point.lat,
          lng: point.lng,
          speed: point.speed,
          heading: point.heading,
          capturedAt: point.capturedAt.toISOString(),
        };
        const tripIdText = trip.id.toString();
        realtime.toCompany(scope.companyId, realtimeEvents.tripLocation, { tripId: tripIdText, ...position });
        // Con hermanos en el mismo viaje, mientras alguno siga en su ventana (RN-50).
        for (const [userId, kids] of await familiesOf(scope, trip)) {
          if (!kids.some((one) => inWindow(trip, one))) continue;
          realtime.toUsers([userId], realtimeEvents.trackingLocation, {
            tripId: tripIdText,
            passengerIds: ids(kids),
            ...position,
          });
        }
      }),
  };
}
