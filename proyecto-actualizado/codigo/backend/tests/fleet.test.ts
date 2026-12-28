import { describe, expect, it } from 'vitest';
import { tripWorld } from './helpers/trips';

/** Un viaje en curso con GPS, otro en curso sin puntos todavía y uno terminado. */
async function fleet() {
  const world = await tripWorld();
  const route = await world.activeRoute([
    ['Ana', 'A'],
    ['Leo', 'B'],
  ]);
  const started = await world.start(route.id);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  const original = world.memory.fullTrips.at(-1)!;
  let next = 770_000n;
  const copy = (change: Partial<typeof original>) => {
    const trip = { ...original, id: next++, clientId: `copy-${next}`, ...change };
    world.memory.fullTrips.push(trip);
    return trip.id.toString();
  };
  const quiet = copy({ startedAt: new Date('2026-12-16T11:00:00Z') });
  copy({ status: 'FINISHED', finishedAt: new Date('2026-12-16T11:30:00Z') });
  const send = (points: object[]) => world.driverClient.post(`/trips/${started.body.id}/locations`, { points });
  return { ...world, live: started.body.id as string, quiet, send };
}

describe('flota en vivo (E-10)', () => {
  it('[E-10] the company sees its trips in progress, with progress and the last GPS position', async () => {
    const world = await fleet();
    await world.send([
      { lat: -34.91, lng: -56.16, speed: 30.5, heading: 90, capturedAt: '2026-12-16T12:02:00.000Z' },
      { lat: -34.9, lng: -56.16, capturedAt: '2026-12-16T12:01:00.000Z' },
    ]);
    const response = await world.client.get('/trips/in-progress');
    expect(response.status).toBe(200);
    expect(response.body.data.map((one: { id: string }) => one.id)).toEqual([world.live, world.quiet]);
    expect(response.body.data[0]).toMatchObject({
      route: { name: 'Ida escuela' },
      status: 'IN_PROGRESS',
      driver: { id: world.driver.userId.toString() },
      vehicle: { licensePlate: world.vehicle.licensePlate },
      passengers: { boarded: 0, noShow: 0, notRiding: 0, unmarked: 2 },
      // El más nuevo por hora de toma, aunque llegó primero.
      position: { lat: -34.91, lng: -56.16, speed: 30.5, heading: 90, capturedAt: '2026-12-16T12:02:00.000Z' },
    });
    expect(response.body.data[1].position).toBeNull();
  });

  it('[E-10] [RN-08] only the administrator, and only for its company', async () => {
    const world = await fleet();
    expect((await world.driverClient.get('/trips/in-progress')).status).toBe(403);
    const foreign = world.as(await world.userWith(['ADMIN'], world.other.id));
    expect((await foreign.get('/trips/in-progress')).body).toEqual({ data: [] });
  });
});
