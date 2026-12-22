import { describe, expect, it } from 'vitest';
import { createJobs } from '../src/jobs';
import { testConfig } from './helpers/app';
import { tripWorld } from './helpers/trips';

/** Un viaje en curso de hoy (16/12) y copias suyas de otros días, en curso o ya cerradas. */
async function staleTrips() {
  const world = await tripWorld();
  const route = await world.activeRoute([['Ana', 'A']]);
  const started = await world.start(route.id);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  const original = world.memory.fullTrips.at(-1)!;
  let next = 880_000n;
  const copy = (change: Partial<typeof original>) => {
    const trip = { ...original, id: next++, clientId: `copy-${next}`, ...change };
    world.memory.fullTrips.push(trip);
    return trip;
  };
  const statusOf = (id: bigint) => world.memory.fullTrips.find((trip) => trip.id === id)!;
  return { ...world, today: original, copy, statusOf };
}

describe('cierre solo de viajes viejos (RN-45)', () => {
  it('[RN-45] closes the trips left in progress from a day before, and not today’s nor the ones already closed', async () => {
    const world = await staleTrips();
    const yesterday = world.copy({ date: '2026-12-15' });
    const lastWeek = world.copy({ date: '2026-12-09' });
    const finished = world.copy({
      date: '2026-12-15',
      status: 'FINISHED',
      finishedAt: new Date('2026-12-15T13:00:00Z'),
    });
    world.clock.advance(60_000);

    expect(await world.services.trips.closeStale()).toEqual({ closed: 2 });
    for (const trip of [yesterday, lastWeek]) {
      expect(world.statusOf(trip.id)).toMatchObject({
        status: 'AUTO_CLOSED',
        finishedAt: new Date('2026-12-16T12:01:00Z'),
      });
    }
    expect(world.statusOf(world.today.id).status).toBe('IN_PROGRESS');
    expect(world.statusOf(finished.id)).toMatchObject({
      status: 'FINISHED',
      finishedAt: new Date('2026-12-15T13:00:00Z'),
    });
    // Otra vez: no queda nada por cerrar.
    expect(await world.services.trips.closeStale()).toEqual({ closed: 0 });
  });

  it('[RN-45] [RNF-19] «a day before» is in the time zone of the company', async () => {
    const world = await staleTrips();
    // 12:00 UTC del 16/12 ya es 17/12 en Kiritimati (UTC+14): el viaje del 16 quedó de ayer.
    world.memory.companies.find((company) => company.id === world.company.id)!.timeZone = 'Pacific/Kiritimati';
    expect(await world.services.trips.closeStale()).toEqual({ closed: 1 });
    expect(world.statusOf(world.today.id).status).toBe('AUTO_CLOSED');
  });

  it('[RN-45] a closed trip frees its route, and the driver cannot mark on it any more', async () => {
    const world = await staleTrips();
    world.memory.companies.find((company) => company.id === world.company.id)!.timeZone = 'Pacific/Kiritimati';
    await world.services.trips.closeStale();
    const trip = (await world.driverClient.get(`/trips/${world.today.id}`)).body;
    expect(trip.status).toBe('AUTO_CLOSED');
    const refused = await world.driverClient.post(`/trips/${world.today.id}/finish`, {});
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('TRIP_CLOSED');
  });

  it('[RN-45] closeStaleTripsJob runs at the start of every hour', async () => {
    const world = await staleTrips();
    world.copy({ date: '2026-12-15' });
    const job = createJobs(world.services, testConfig()).find((item) => item.name === 'closeStaleTripsJob')!;
    expect(job.nextRun(new Date('2026-12-16T12:00:00.000Z'))).toEqual(new Date('2026-12-16T13:00:00.000Z'));
    expect(await job.run()).toEqual({ closed: 1 });
  });
});
