import type { Trip } from '@micros/shared';
import { routeWorld, type Home } from './routes';

export const CLIENT = 'b3c1f0aa-0d4e-4a8e-9f00-000000000001';
export const OTHER_CLIENT = 'b3c1f0aa-0d4e-4a8e-9f00-000000000002';
// El reloj de los tests: miércoles 16/12/2026, 9:00 en Montevideo.
export const TODAY = '2026-12-16';

export async function tripWorld() {
  const world = await routeWorld();
  const { client, vehicle, driver } = world;
  const driverClient = world.as(driver);

  /** Un recorrido de ida confirmado, del conductor, con esos chicos. */
  async function activeRoute(kids: [string, Home][], data: object = {}, driverId = driver.userId) {
    const route = await world.draft({ roundTrip: false, name: 'Ida escuela' });
    await client.patch(`/routes/${route.id}`, {
      vehicleId: vehicle.id.toString(),
      driverId: driverId.toString(),
      ...data,
    });
    const children = kids.map(([name, home]) => world.child(name, home));
    await world.assign(
      route.id,
      children.map((one) => one.id),
    );
    const confirmed = await client.post(`/routes/${route.id}/confirm`);
    if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
    return { id: route.id, children };
  }
  const start = (routeId: string, clientId = CLIENT, as = driverClient) => as.post('/trips', { routeId, clientId });
  const absent = (passengerId: bigint) =>
    world.memory.absences.push({ passengerId, direction: 'BOTH', from: TODAY, to: TODAY });
  const today = async () => (await driverClient.get('/trips/today')).body;

  return { ...world, driverClient, activeRoute, start, absent, today };
}

/** El viaje en pocas palabras: cada parada con su hora, y cada pasajero con dónde sube, dónde baja y su estado. */
export const summary = (trip: Trip) => {
  const stop = (id: string) => trip.stops.find((one) => one.id === id)!.name;
  return {
    stops: trip.stops.map((one) => `${one.type} ${one.name} ${one.estimatedTime}`),
    passengers: trip.passengers.map(
      (one) => `${one.passenger.firstName} ${stop(one.homeStopId)} → ${stop(one.destinationStopId)} ${one.status}`,
    ),
  };
};
