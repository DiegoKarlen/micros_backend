import type { Trip } from '@micros/shared';
import { summary, tripWorld } from './trips';

export const at = (minute: number) => `2026-12-16T12:${String(minute).padStart(2, '0')}:00.000Z`;
let uuid = 0;
export const nextId = () => `c0ffee00-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;

/**
 * Un viaje en curso del conductor. Ana y Leo van a la escuela; Sol, al club. En la ida, las casas
 * (A, B, C) y después la escuela y el club; en la vuelta, al revés.
 */
export async function liveTrip(
  direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND',
  /** Lo que hay que preparar antes de iniciar el viaje (por ejemplo, las familias). */
  beforeStart: (world: Awaited<ReturnType<typeof tripWorld>>) => Promise<void> = async () => {},
) {
  const world = await tripWorld();
  const { client, school, club } = world;
  const outbound = await world.draft({ roundTrip: true, name: 'Escuela' }, [school, club]);
  await client.patch(`/routes/${outbound.id}`, {
    vehicleId: world.vehicle.id.toString(),
    driverId: world.driver.userId.toString(),
  });
  const kids = [world.child('Ana', 'A'), world.child('Leo', 'B'), world.child('Sol', 'C', { destinationId: club.id })];
  await world.assign(
    outbound.id,
    kids.map((one) => one.id),
  );
  const confirmed = await client.post(`/routes/${outbound.id}/confirm`);
  if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
  const routeId = direction === 'OUTBOUND' ? outbound.id : outbound.pairedRouteId!;
  await beforeStart(world);
  const started = await world.start(routeId);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  let trip: Trip = started.body;
  const driver = world.driverClient;
  const who = (name: string) => trip.passengers.find((one) => one.passenger.firstName === name)!.id;
  const stop = (name: string) => trip.stops.find((one) => one.name === name)!.id;
  /** Manda marcas como [nombre, estado, minuto]; deja el viaje como quedó. */
  async function mark(list: [string, string, number, string?][], as = driver) {
    const response = await as.post(`/trips/${trip.id}/marks`, {
      marks: list.map(([name, status, minute, correctsMarkId]) => ({
        tripPassengerId: who(name),
        status,
        clientId: nextId(),
        capturedAt: at(minute),
        ...(correctsMarkId && { correctsMarkId }),
      })),
    });
    if (response.status === 200) trip = response.body.trip;
    return response;
  }
  const action = async (verb: 'arrive' | 'depart', place: string, body: object = {}) => {
    const response = await driver.post(`/trips/${trip.id}/stops/${stop(place)}/${verb}`, body);
    if (response.status === 200) trip = response.body;
    return response;
  };
  const states = () => summary(trip).passengers;
  const current = () => trip;
  return { ...world, trip: current, who, stop, mark, action, states };
}
