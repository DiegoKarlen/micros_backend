import type { Trip } from '@micros/shared';
import { AppError, notFound } from '../lib/errors';
import type { CompanyScope } from '../repositories/company-scope';
import type { Tx } from '../repositories/transaction';
import type { TripRecord, TripRepository } from '../repositories/trip.repository';
import { isAdmin } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import { person } from './route-editor';

export const tripAccessMessages = {
  finished: 'Este viaje ya terminó.',
  canceled: 'Este viaje se canceló.',
};

export const toTripDto = (trip: TripRecord): Trip => ({
  id: trip.id.toString(),
  route: { id: trip.route.id.toString(), name: trip.route.name },
  direction: trip.direction,
  date: trip.date,
  status: trip.status,
  startedAt: trip.startedAt.toISOString(),
  finishedAt: trip.finishedAt?.toISOString() ?? null,
  cancellationReason: trip.cancellationReason,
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

/**
 * El viaje, para quien lo puede ver: la empresa, cualquiera; el conductor, solo los suyos. Con
 * `driverOnly`, solo su conductor, aunque además sea administrador (marcar, llegar, salir). Lo demás, 404 (RN-08).
 */
export async function findTrip(
  trips: TripRepository,
  access: Access,
  id: bigint,
  options: { driverOnly?: boolean; tx?: Tx } = {},
): Promise<TripRecord> {
  const trip = await trips.findById(companyScopeOf(access), id, options.tx);
  const own = trip?.driver.id === access.userId;
  if (!trip || !(own || (!options.driverOnly && isAdmin(access)))) throw notFound();
  return trip;
}

/** Un viaje terminado o cancelado no acepta más marcas (V-09, V-10). */
export function closedError(trip: TripRecord): AppError {
  const message = trip.status === 'CANCELED' ? tripAccessMessages.canceled : tripAccessMessages.finished;
  return new AppError(409, 'TRIP_CLOSED', message);
}

/** Bloquea el viaje y lo lee de nuevo, en curso: lo que haga después va de a uno. */
export async function lockInProgress(trips: TripRepository, access: Access, id: bigint, tx: Tx): Promise<TripRecord> {
  const scope: CompanyScope = companyScopeOf(access);
  await trips.lock(scope, id, tx);
  const trip = await findTrip(trips, access, id, { driverOnly: true, tx });
  if (trip.status !== 'IN_PROGRESS') throw closedError(trip);
  return trip;
}
