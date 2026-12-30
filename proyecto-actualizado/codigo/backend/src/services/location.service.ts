import type { TripLocationsRequest, TripLocationsResult, TripPath } from '@micros/shared';
import type { Clock } from '../lib/clock';
import type { Logger } from '../lib/logger';
import type { ArrivingNotices } from './arriving-notices';
import { distanceMeters, round6 } from '../lib/places';
import type { LocationRecord, LocationRepository } from '../repositories/location.repository';
import type { TripRepository } from '../repositories/trip.repository';
import type { LiveTripService } from './live-trip.service';
import { closedError, findTrip } from './trip-access';
import { companyScopeOf, type Access } from './permission.service';

export interface LocationService {
  save(access: Access, tripId: bigint, input: TripLocationsRequest): Promise<TripLocationsResult>;
  path(access: Access, tripId: bigint): Promise<TripPath>;
}

/** Tope de la columna SMALLINT de la precisión. */
const MAX_ACCURACY_M = 32_767;
const MINUTE_MS = 60_000;

/** Los kilómetros entre punto y punto, en orden, con un decimal. */
const kilometers = (points: LocationRecord[]) => {
  let meters = 0;
  for (let i = 1; i < points.length; i++) meters += distanceMeters(points[i - 1]!, points[i]!);
  return Math.round(meters / 100) / 10;
};

/** LocationService (doc 8, módulo 12): los puntos del GPS y el camino recorrido. */
export function createLocationService(deps: {
  trips: TripRepository;
  locations: LocationRepository;
  arriving: ArrivingNotices;
  live: LiveTripService;
  logger: Logger;
  clock: Clock;
}): LocationService {
  const { trips, locations, arriving, live, logger, clock } = deps;

  return {
    async save(access, tripId, input) {
      // Solo el celular del conductor manda su GPS (V-12).
      const trip = await findTrip(trips, access, tripId, { driverOnly: true });
      // Uno cancelado no acepta más; uno terminado, solo los atrasados de la cola (RN-44).
      if (trip.status === 'CANCELED') throw closedError(trip);
      const until = trip.finishedAt;
      const points = input.points
        .map((point) => ({
          lat: round6(point.lat),
          lng: round6(point.lng),
          accuracyM: point.accuracyM === undefined ? null : Math.min(Math.round(point.accuracyM), MAX_ACCURACY_M),
          speed: point.speed === undefined ? null : Math.round(point.speed * 100) / 100,
          heading: point.heading === undefined ? null : Math.round(point.heading) % 360,
          capturedAt: new Date(point.capturedAt),
        }))
        .filter((point) => until === null || point.capturedAt <= until);
      const saved = await locations.save(trip.id, points, clock());
      if (trip.status === 'IN_PROGRESS' && saved > 0) {
        const scope = companyScopeOf(access);
        // Con la última posición, que puede no ser de este lote si la cola mandó puntos viejos (V-13).
        const latest = (await locations.latest(scope, [trip.id])).get(trip.id)!;
        // «Está llegando» nunca hace fallar el envío del GPS (RN-53).
        await arriving.check(scope, trip, latest).catch((error: unknown) => {
          logger.error({ err: error }, 'arriving check failed');
        });
        // En vivo a la flota y a las familias en su ventana (E-10, F-05).
        await live.locationSaved(scope, trip.id);
      }
      return { saved };
    },

    async path(access, tripId) {
      const trip = await findTrip(trips, access, tripId);
      const points = await locations.path(companyScopeOf(access), trip.id);
      const end = trip.finishedAt ?? clock();
      return {
        points: points.map(({ lat, lng, capturedAt }) => ({ lat, lng, capturedAt: capturedAt.toISOString() })),
        distanceKm: kilometers(points),
        durationMinutes: Math.round((end.getTime() - trip.startedAt.getTime()) / MINUTE_MS),
      };
    },
  };
}
