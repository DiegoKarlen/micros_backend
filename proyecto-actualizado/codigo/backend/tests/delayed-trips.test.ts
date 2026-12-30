import { describe, expect, it } from 'vitest';
import { createJobs } from '../src/jobs';
import { DELAYED_TRIP_MINUTES, DELAYED_WINDOW_MINUTES, delayedTexts } from '../src/services/delayed-trips.service';
import { testConfig } from './helpers/app';
import { TODAY, tripWorld } from './helpers/trips';

/**
 * Un recorrido de ida que sale a las 8:40 con Ana y Leo (hermanos de distintas familias). El reloj de
 * los tests está a las 9:00 en Montevideo: ya pasaron 20 minutos de la hora de salida.
 */
async function delayedWorld(departureTime = '08:40') {
  const world = await tripWorld();
  const route = await world.activeRoute(
    [
      ['Ana', 'A'],
      ['Leo', 'B'],
    ],
    { departureTime },
  );
  const [ana, leo] = route.children.map((one) => one.id);
  for (const link of world.memory.familyRoles) link.active = false;
  const family = async (passengerId: bigint, role: 'GUARDIAN' | 'AUTHORIZED' = 'GUARDIAN') => {
    const user = await world.userWith(['GUARDIAN']);
    for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
    world.memory.addFamily(user.userId, passengerId, role);
    return user.userId;
  };
  const mother = await family(ana!);
  const grandma = await family(ana!, 'AUTHORIZED');
  const father = await family(leo!);
  const delayed = () => world.memory.notifications.filter((one) => one.type === 'DELAYED');
  const inbox = () =>
    delayed()
      .map((one) => one.userId)
      .sort((a, b) => Number(a - b));
  const check = () => world.services.delayedTrips.check();
  const sorted = (ids: bigint[]) => [...ids].sort((a, b) => Number(a - b));
  return { ...world, route, ana: ana!, leo: leo!, mother, grandma, father, delayed, inbox, check, sorted };
}

describe('viaje demorado (N-07, RN-52, D-53)', () => {
  it('[N-07] tells the families of the children who ride today and the admins, once', async () => {
    const world = await delayedWorld();
    expect(DELAYED_TRIP_MINUTES).toBe(15);
    expect(await world.check()).toEqual({ notified: 1 });
    expect(world.inbox()).toEqual(world.sorted([world.mother, world.grandma, world.father, world.admin.userId]));
    expect(world.delayed()[0]).toMatchObject({
      title: 'El viaje de Ida escuela viene demorado',
      body: 'Todavía no salió. Tenía que salir a las 08:40.',
      passengerId: null,
      tripId: null,
      data: { routeId: world.route.id, date: TODAY },
    });
    expect(delayedTexts.title('Vuelta')).toBe('El viaje de Vuelta viene demorado');
    // Una vez: la corrida siguiente no repite.
    world.clock.advance(60_000);
    expect(await world.check()).toEqual({ notified: 0 });
    expect(world.delayed()).toHaveLength(4);
  });

  it('[RN-52] goes out 15 minutes after the departure time', async () => {
    // Sale a las 8:46: a las 9:00 falta un minuto; a las 9:01, justo.
    const world = await delayedWorld('08:46');
    expect(await world.check()).toEqual({ notified: 0 });
    world.clock.advance(60_000);
    expect(await world.check()).toEqual({ notified: 1 });
  });

  it('[RN-52] only during the hour after (D-53): its last minute goes out', async () => {
    // Sale a las 7:46: avisa de 8:01 a 9:00, y a las 9:00 es su último minuto.
    expect(DELAYED_WINDOW_MINUTES).toBe(60);
    expect(await (await delayedWorld('07:46')).check()).toEqual({ notified: 1 });
  });

  it('[RN-52] only during the hour after (D-53): one minute later, nothing', async () => {
    expect(await (await delayedWorld('07:45')).check()).toEqual({ notified: 0 });
  });

  it('[RN-52] the minutes come from the parameter', async () => {
    const world = await delayedWorld();
    world.memory.parameters.set('delayed_trip_minutes', '30');
    world.services.parameters.invalidate();
    expect(await world.check()).toEqual({ notified: 0 });
    world.clock.advance(10 * 60_000);
    expect(await world.check()).toEqual({ notified: 1 });
  });

  it('[N-07] nothing goes out if the trip already started, even if it finished', async () => {
    const world = await delayedWorld();
    const started = await world.start(world.route.id);
    expect(started.status).toBe(201);
    expect(await world.check()).toEqual({ notified: 0 });
    await world.driverClient.post(`/trips/${started.body.id}/finish`, {});
    expect(await world.check()).toEqual({ notified: 0 });
    expect(world.delayed()).toEqual([]);
  });

  it('[N-07] not to the families of a child who does not ride today', async () => {
    const world = await delayedWorld();
    world.absent(world.leo);
    expect(await world.check()).toEqual({ notified: 1 });
    expect(world.inbox()).toEqual(world.sorted([world.mother, world.grandma, world.admin.userId]));
  });

  it('[N-07] with nobody riding, to nobody', async () => {
    const empty = await delayedWorld();
    empty.absent(empty.ana);
    empty.absent(empty.leo);
    expect(await empty.check()).toEqual({ notified: 0 });
    expect(empty.delayed()).toEqual([]);
  });

  it('[N-07] only routes that run today', async () => {
    const world = await delayedWorld();
    await world.client.patch(`/routes/${world.route.id}`, { weekdays: [1, 2, 4, 5] });
    expect(await world.check()).toEqual({ notified: 0 });
  });

  it('[N-07] only active routes', async () => {
    const world = await delayedWorld();
    world.memory.routes.find((one) => one.id === BigInt(world.route.id))!.status = 'INACTIVE';
    expect(await world.check()).toEqual({ notified: 0 });
  });

  it.each(['SUSPENDED', 'INACTIVE'] as const)('[N-07] not for a company %s', async (status) => {
    const world = await delayedWorld();
    world.memory.companies.find((one) => one.id === world.company.id)!.status = status;
    expect(await world.check()).toEqual({ notified: 0 });
  });

  it('[N-07] yes for a company in trial', async () => {
    const world = await delayedWorld();
    world.memory.companies.find((one) => one.id === world.company.id)!.status = 'TRIAL';
    expect(await world.check()).toEqual({ notified: 1 });
  });

  it('[RNF-19] the departure time is in the time zone of the company', async () => {
    // 9:00 en Montevideo son 6:00 en Ciudad de México: un recorrido de las 8:40 avisa a las 8:55 de allá.
    const world = await delayedWorld();
    world.memory.companies.find((one) => one.id === world.company.id)!.timeZone = 'America/Mexico_City';
    expect(await world.check()).toEqual({ notified: 0 });
    world.clock.advance(174 * 60_000);
    expect(await world.check()).toEqual({ notified: 0 });
    world.clock.advance(60_000);
    expect(await world.check()).toEqual({ notified: 1 });
  });

  it('[N-07] a person who turned the type off gets nothing', async () => {
    const world = await delayedWorld();
    await world.memory.repositories.notificationPreferences.save(world.father, { types: { DELAYED: false } });
    await world.check();
    expect(world.inbox()).toEqual(world.sorted([world.mother, world.grandma, world.admin.userId]));
  });

  it('[N-07] delayedTripsJob runs at the start of every minute', async () => {
    const world = await delayedWorld();
    const job = createJobs(world.services, testConfig()).find((item) => item.name === 'delayedTripsJob')!;
    expect(job.nextRun(new Date('2026-12-16T12:00:30.500Z'))).toEqual(new Date('2026-12-16T12:01:00.000Z'));
    expect(job.nextRun(new Date('2026-12-16T12:01:00.000Z'))).toEqual(new Date('2026-12-16T12:02:00.000Z'));
    expect(await job.run()).toEqual({ notified: 1 });
  });
});
