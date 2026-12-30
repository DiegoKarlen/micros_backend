import type { Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { tripWorld } from './helpers/trips';

const at = (minute: number) => `2026-12-16T12:${String(minute).padStart(2, '0')}:00.000Z`;
let uuid = 0;
const nextId = () => `11fe0000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;

/**
 * Ana (casa A) y Leo (casa B) van a la escuela; Sol (casa C), al club. La mamá sigue a Ana; el papá, a
 * Leo y a Sol. Nadie más es familia de ellos.
 */
async function live(direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND') {
  const world = await tripWorld();
  const { client, school, club } = world;
  const outbound = await world.draft({ roundTrip: true, name: 'Escuela' }, [school, club]);
  await client.patch(`/routes/${outbound.id}`, {
    vehicleId: world.vehicle.id.toString(),
    driverId: world.driver.userId.toString(),
  });
  const kids = [world.child('Ana', 'A'), world.child('Leo', 'B'), world.child('Sol', 'C', { destinationId: club.id })];
  const [ana, leo, sol] = kids.map((one) => one.id);
  await world.assign(
    outbound.id,
    kids.map((one) => one.id),
  );
  const confirmed = await client.post(`/routes/${outbound.id}/confirm`);
  if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
  for (const link of world.memory.familyRoles) link.active = false;
  const family = async (passengers: bigint[]) => {
    const user = await world.userWith(['GUARDIAN']);
    for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
    for (const id of passengers) world.memory.addFamily(user.userId, id, 'GUARDIAN');
    return user.userId;
  };
  const mother = await family([ana!]);
  const father = await family([leo!, sol!]);
  let trip: Trip | undefined;
  const sent = world.realtime.sent;
  /**
   * Lo del viaje mandado desde la última vez, y lo deja vacío. Los avisos en vivo (`notification:new`) se
   * prueban en notifications.test.ts y trip-notices.test.ts.
   */
  const take = () => sent.splice(0).filter((one) => !one.event.startsWith('notification:'));
  const start = async () => {
    const started = await world.start(direction === 'OUTBOUND' ? outbound.id : outbound.pairedRouteId!);
    if (started.status !== 201) throw new Error(JSON.stringify(started.body));
    trip = started.body;
  };
  const who = (name: string) => trip!.passengers.find((one) => one.passenger.firstName === name)!.id;
  const stop = (name: string) => trip!.stops.find((one) => one.name === name)!.id;
  const mark = async (list: [string, string, number][], clientId?: string) => {
    const response = await world.driverClient.post(`/trips/${trip!.id}/marks`, {
      marks: list.map(([name, status, minute]) => ({
        tripPassengerId: who(name),
        status,
        clientId: clientId ?? nextId(),
        capturedAt: at(minute),
      })),
    });
    if (response.status !== 200) throw new Error(JSON.stringify(response.body));
    trip = response.body.trip;
    return response.body;
  };
  const action = async (verb: 'arrive' | 'depart', place: string, minute: number) => {
    const response = await world.driverClient.post(`/trips/${trip!.id}/stops/${stop(place)}/${verb}`, {
      capturedAt: at(minute),
    });
    if (response.status !== 200) throw new Error(JSON.stringify(response.body));
    trip = response.body;
  };
  const gps = async (...points: [number, number][]) => {
    const response = await world.driverClient.post(`/trips/${trip!.id}/locations`, {
      points: points.map(([lat, minute]) => ({ lat, lng: -56.16, speed: 8.5, heading: 90, capturedAt: at(minute) })),
    });
    if (response.status !== 200) throw new Error(JSON.stringify(response.body));
  };
  const ids = { ana: ana!.toString(), leo: leo!.toString(), sol: sol!.toString() };
  return { ...world, mother, father, ids, start, mark, action, gps, take, trip: () => trip! };
}

const position = (lat: number, minute: number) => ({
  lat,
  lng: -56.16,
  speed: 8.5,
  heading: 90,
  capturedAt: at(minute),
});

describe('tiempo real del viaje (E-10, F-04, F-05, RN-50)', () => {
  it('[E-10] [F-04] a trip that starts: to the company fleet, and to each family only about its own children', async () => {
    const world = await live();
    world.take();
    await world.start();
    const tripId = world.trip().id;
    expect(world.take()).toEqual([
      { rooms: [`company:${world.company.id}`], event: 'trip:started', payload: { tripId, status: 'IN_PROGRESS' } },
      {
        rooms: [`user:${world.mother}`],
        event: 'tracking:status',
        payload: { tripId, passengerIds: [world.ids.ana] },
      },
      {
        rooms: [`user:${world.father}`],
        event: 'tracking:status',
        payload: { tripId, passengerIds: [world.ids.leo, world.ids.sol] },
      },
    ]);
  });

  it('[E-10] [F-05] [RN-50] on the way out: the position to the fleet, and to each family until its last child arrives', async () => {
    const world = await live();
    await world.start();
    const tripId = world.trip().id;
    world.take();
    await world.gps([-34.95, 1]);
    expect(world.take()).toEqual([
      { rooms: [`company:${world.company.id}`], event: 'trip:location', payload: { tripId, ...position(-34.95, 1) } },
      {
        rooms: [`user:${world.mother}`],
        event: 'tracking:location',
        payload: { tripId, passengerIds: [world.ids.ana], ...position(-34.95, 1) },
      },
      {
        rooms: [`user:${world.father}`],
        event: 'tracking:location',
        payload: { tripId, passengerIds: [world.ids.leo, world.ids.sol], ...position(-34.95, 1) },
      },
    ]);

    // Ana, Leo y Sol suben; en la escuela bajan Ana y Leo. Al papá le queda Sol, que va al club.
    await world.mark([
      ['Ana', 'BOARDED', 2],
      ['Leo', 'BOARDED', 3],
      ['Sol', 'BOARDED', 4],
    ]);
    await world.action('arrive', 'Escuela', 5);
    world.take();
    await world.gps([-34.9, 6]);
    expect(world.take().map(({ rooms, event }) => [rooms, event])).toEqual([
      [[`company:${world.company.id}`], 'trip:location'],
      [[`user:${world.father}`], 'tracking:location'],
    ]);
    await world.action('arrive', 'Club', 7);
    world.take();
    await world.gps([-34.89, 8]);
    expect(world.take().map(({ rooms, event }) => [rooms, event])).toEqual([
      [[`company:${world.company.id}`], 'trip:location'],
    ]);
  });

  it('[F-05] [RN-50] on the way back: a family gets the position only after «Salí de» its child’s destination', async () => {
    const world = await live('RETURN');
    await world.start();
    world.take();
    await world.gps([-34.95, 1]);
    expect(world.take().map(({ event }) => event)).toEqual(['trip:location']);
    await world.mark([
      ['Ana', 'BOARDED', 2],
      ['Leo', 'NO_SHOW', 2],
    ]);
    await world.action('depart', 'Escuela', 3);
    world.take();
    await world.gps([-34.94, 4]);
    expect(world.take().map(({ rooms, event }) => [rooms, event])).toEqual([
      [[`company:${world.company.id}`], 'trip:location'],
      [[`user:${world.mother}`], 'tracking:location'],
    ]);
  });

  it('[E-10] [V-13] the latest point goes out even when the queue sends older ones later; a closed trip sends none', async () => {
    const world = await live();
    await world.start();
    await world.gps([-34.95, 10]);
    world.take();
    // Puntos atrasados de la cola: el micro sigue donde estaba.
    await world.gps([-34.99, 4], [-34.98, 5]);
    expect(world.take()[0]).toEqual({
      rooms: [`company:${world.company.id}`],
      event: 'trip:location',
      payload: { tripId: world.trip().id, ...position(-34.95, 10) },
    });
    // Repetidos: no hay nada nuevo que mandar.
    await world.gps([-34.95, 10]);
    expect(world.take()).toEqual([]);
    // Terminado, acepta los puntos tomados antes (la cola), pero ya no van en vivo.
    expect((await world.driverClient.post(`/trips/${world.trip().id}/finish`, {})).status).toBe(200);
    world.take();
    await world.gps([-34.9, 0]);
    expect(world.memory.locations).toHaveLength(4);
    expect(world.take()).toEqual([]);
  });

  it('[F-04] marks, «Llegué a» and «Salí de» tell the families, once each, and not the fleet', async () => {
    const world = await live();
    await world.start();
    world.take();
    const status = (passengerIds: string[], user: bigint) => ({
      rooms: [`user:${user}`],
      event: 'tracking:status',
      payload: { tripId: world.trip().id, passengerIds },
    });
    const clientId = nextId();
    await world.mark([['Ana', 'BOARDED', 2]], clientId);
    expect(world.take()).toEqual([
      status([world.ids.ana], world.mother),
      status([world.ids.leo, world.ids.sol], world.father),
    ]);
    // La misma marca reenviada por la cola, y una que no vale, no cambian nada.
    await world.mark([['Ana', 'BOARDED', 2]], clientId);
    expect((await world.mark([['Ana', 'NO_SHOW', 1]])).rejected).toEqual([]);
    expect(world.take()).toEqual([]);
    await world.action('arrive', 'Escuela', 5);
    expect(world.take()).toHaveLength(2);
    await world.action('arrive', 'Escuela', 6);
    expect(world.take()).toEqual([]);
  });

  it('[V-18] a «Salí de» on the way back tells the families once', async () => {
    const world = await live('RETURN');
    await world.start();
    await world.mark([
      ['Ana', 'BOARDED', 2],
      ['Leo', 'BOARDED', 2],
    ]);
    world.take();
    await world.action('depart', 'Escuela', 3);
    expect(world.take().map(({ event }) => event)).toEqual(['tracking:status', 'tracking:status']);
    await world.action('depart', 'Escuela', 4);
    expect(world.take()).toEqual([]);
  });

  it('[E-10] [RN-45] finished, canceled or closed on its own: to the fleet with its status, once', async () => {
    const finished = await live();
    await finished.start();
    finished.take();
    const finish = () => finished.driverClient.post(`/trips/${finished.trip().id}/finish`, {});
    expect((await finish()).status).toBe(200);
    expect(finished.take()[0]).toEqual({
      rooms: [`company:${finished.company.id}`],
      event: 'trip:finished',
      payload: { tripId: finished.trip().id, status: 'FINISHED' },
    });
    expect((await finish()).status).toBe(200);
    expect(finished.take()).toEqual([]);

    const canceled = await live();
    await canceled.start();
    canceled.take();
    await canceled.driverClient.post(`/trips/${canceled.trip().id}/cancel`, { reason: 'Se rompió' });
    expect(canceled.take().map(({ event, payload }) => [event, payload])).toEqual([
      ['trip:finished', { tripId: canceled.trip().id, status: 'CANCELED' }],
      ['tracking:status', { tripId: canceled.trip().id, passengerIds: [canceled.ids.ana] }],
      ['tracking:status', { tripId: canceled.trip().id, passengerIds: [canceled.ids.leo, canceled.ids.sol] }],
    ]);

    const stale = await live();
    await stale.start();
    stale.take();
    stale.clock.advance(24 * 60 * 60_000);
    expect(await stale.services.trips.closeStale()).toEqual({ closed: 1 });
    expect(stale.take()[0]).toEqual({
      rooms: [`company:${stale.company.id}`],
      event: 'trip:finished',
      payload: { tripId: stale.trip().id, status: 'AUTO_CLOSED' },
    });
    expect(await stale.services.trips.closeStale()).toEqual({ closed: 0 });
    expect(stale.take()).toEqual([]);
  });

  it('[E-10] if sending fails, the trip goes on and the error stays in the log', async () => {
    const world = await live();
    await world.start();
    // Mandar a las salas de las familias falla; a la de la empresa, no.
    world.realtime.realtime.attach({
      to: (room) => ({
        emit: (event, payload) => {
          if (String(room).startsWith('user:')) throw new Error('down');
          world.realtime.sent.push({ rooms: [room].flat(), event, payload });
        },
      }),
      in: () => ({ disconnectSockets: () => undefined }),
    });
    world.take();
    await world.gps([-34.95, 1]);
    await world.mark([['Ana', 'BOARDED', 2]]);
    expect(world.take().map(({ event }) => event)).toEqual(['trip:location']);
    expect(world.logLines.filter((line) => String(line.msg).startsWith('realtime'))).toEqual([
      expect.objectContaining({ msg: 'realtime location failed', tripId: world.trip().id }),
      expect.objectContaining({ msg: 'realtime trip change failed', tripId: world.trip().id }),
    ]);
  });
});
