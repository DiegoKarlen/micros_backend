import type { Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { tripWorld } from './helpers/trips';

const at = (minute: number) => `2026-12-16T12:${String(minute).padStart(2, '0')}:00.000Z`;
let uuid = 0;
const nextId = () => `7ac4e000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;

/**
 * Ana (casa A) y Leo (casa B) van a la escuela; Sol (casa C), al club. La mamá de Ana la sigue; en la
 * ida el micro pasa por A, B y C, y después por la escuela y el club; en la vuelta, al revés.
 */
async function following(direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND') {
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
  const [ana, , sol] = kids;
  const family = async (passengers: bigint[], role: 'GUARDIAN' | 'AUTHORIZED' = 'GUARDIAN') => {
    const user = await world.userWith([role]);
    for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
    for (const id of passengers) world.memory.addFamily(user.userId, id, role);
    return world.as(user);
  };
  const mother = await family([ana!.id]);
  const routeId = direction === 'OUTBOUND' ? outbound.id : outbound.pairedRouteId!;
  const start = async () => {
    const started = await world.start(routeId);
    if (started.status !== 201) throw new Error(JSON.stringify(started.body));
    trip = started.body;
  };
  let trip: Trip | undefined;
  const who = (name: string) => trip!.passengers.find((one) => one.passenger.firstName === name)!.id;
  const stop = (name: string) => trip!.stops.find((one) => one.name === name)!.id;
  const mark = async (list: [string, string, number][]) => {
    const response = await world.driverClient.post(`/trips/${trip!.id}/marks`, {
      marks: list.map(([name, status, minute]) => ({
        tripPassengerId: who(name),
        status,
        clientId: nextId(),
        capturedAt: at(minute),
      })),
    });
    if (response.status !== 200 || response.body.rejected.length > 0) throw new Error(JSON.stringify(response.body));
    trip = response.body.trip;
  };
  const action = async (verb: 'arrive' | 'depart', place: string, minute: number) => {
    const response = await world.driverClient.post(`/trips/${trip!.id}/stops/${stop(place)}/${verb}`, {
      capturedAt: at(minute),
    });
    if (response.status !== 200) throw new Error(JSON.stringify(response.body));
    trip = response.body;
  };
  const gps = (lat: number, minute: number) =>
    world.driverClient.post(`/trips/${trip!.id}/locations`, { points: [{ lat, lng: -56.16, capturedAt: at(minute) }] });
  const view = async (as = mother, passengerId = ana!.id) => {
    const response = await as.get(`/tracking/passengers/${passengerId}`);
    if (response.status !== 200) throw new Error(JSON.stringify(response.body));
    return response.body;
  };
  return { ...world, kids, ana: ana!, sol: sol!, family, mother, start, mark, action, gps, view, trip: () => trip! };
}

describe('seguimiento de la familia (F-04 a F-10)', () => {
  it('[F-04] [F-05] [F-09] on the way out, before Ana gets on: the phrase, the bus position, the driver and the vehicle', async () => {
    const world = await following();
    await world.start();
    await world.gps(-34.95, 1);
    const body = await world.view();
    expect(body.phrase).toBe('El micro va a buscar a Ana · llega en unos 5 minutos.');
    expect(body.date).toBe('2026-12-16');
    expect(body.passenger).toEqual({ id: world.ana.id.toString(), firstName: 'Ana' });
    expect(body.trip).toMatchObject({
      id: world.trip().id,
      direction: 'OUTBOUND',
      status: 'IN_PROGRESS',
      passengerStatus: 'PENDING',
      inWindow: true,
      driver: { phone: '+598 99 123 456' },
      vehicle: { licensePlate: world.vehicle.licensePlate },
      position: { lat: -34.95, lng: -56.16, speed: null, heading: null, capturedAt: at(1) },
    });
    const driver = world.memory.users.find((user) => user.id === world.driver.userId)!;
    expect(body.trip.driver).toEqual({ firstName: driver.firstName, lastName: driver.lastName, phone: driver.phone });
  });

  it('[F-08] [F-06] [RN-26] the timeline shows only her stop and her destination; other stops come grouped, with no names', async () => {
    const world = await following();
    await world.start();
    const stops = world.trip().stops;
    const home = stops.find((one) => one.name === 'Casa A')!;
    const school = stops.find((one) => one.name === 'Escuela')!;
    const place = (one: typeof home) => ({
      name: one.name,
      addressLine: one.addressLine,
      lat: one.lat,
      lng: one.lng,
      estimatedTime: one.estimatedTime,
    });
    expect((await world.view()).trip.timeline).toEqual([
      { type: 'START', startedAt: at(0) },
      { type: 'HOME', ...place(home), passedAt: null },
      { type: 'OTHER_STOPS', count: 2, passed: 0 },
      { type: 'DESTINATION', ...place(school), passedAt: null },
      { type: 'OTHER_STOPS', count: 1, passed: 0 },
    ]);

    // Leo subió y Ana y Sol todavía esperan: de las dos casas ajenas, pasó una.
    await world.mark([['Leo', 'BOARDED', 1]]);
    expect((await world.view()).trip.timeline[2]).toEqual({ type: 'OTHER_STOPS', count: 2, passed: 1 });
    await world.mark([
      ['Ana', 'NO_SHOW', 1],
      ['Ana', 'BOARDED', 2],
    ]);
    const body = await world.view();
    expect(body.phrase).toBe('Ana subió.');
    expect(body.trip.timeline[1]).toMatchObject({ type: 'HOME', passedAt: at(2) });
    expect(body.trip.timeline[2]).toEqual({ type: 'OTHER_STOPS', count: 2, passed: 1 });
    await world.mark([['Sol', 'BOARDED', 4]]);
    const all = await world.view();
    expect(all.trip.timeline[2]).toEqual({ type: 'OTHER_STOPS', count: 2, passed: 2 });
    expect(all.trip.timeline[1]).toMatchObject({ type: 'HOME', passedAt: at(2) }); // la marca de Sol no es la suya
    // Nada de los otros pasajeros llega al celular (RN-26).
    const text = JSON.stringify(body);
    for (const other of ['Leo', 'Sol', 'Casa B', 'Calle B', 'Casa C', 'Calle C', 'Club']) {
      expect(text, other).not.toContain(other);
    }
  });

  it('[F-05] [RN-50] on the way out the window closes when she gets to her destination, unless a sibling is still on board', async () => {
    const world = await following();
    const both = await world.family([world.ana.id, world.sol.id]);
    await world.start();
    await world.gps(-34.95, 1);
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'BOARDED', 2],
      ['Sol', 'BOARDED', 3],
    ]);
    await world.action('arrive', 'Escuela', 6);

    const alone = await world.view();
    expect(alone.phrase).toBe('Ana llegó a Escuela.');
    expect(alone.trip).toMatchObject({ passengerStatus: 'DROPPED_OFF', inWindow: false, position: null });
    expect(alone.trip.timeline[3]).toMatchObject({ type: 'DESTINATION', passedAt: at(6) });
    // Con Sol todavía arriba, camino al club, la ventana sigue abierta (hasta el último hermano).
    const withSister = await world.view(both);
    expect(withSister.trip).toMatchObject({ inWindow: true, position: { lat: -34.95 } });

    expect(alone.trip.timeline[4]).toEqual({ type: 'OTHER_STOPS', count: 1, passed: 0 });
    await world.action('arrive', 'Club', 9);
    expect((await world.view(both)).trip).toMatchObject({ inWindow: false, position: null });
    expect((await world.view()).trip.timeline[4]).toEqual({ type: 'OTHER_STOPS', count: 1, passed: 1 });
  });

  it('[F-05] [RN-50] on the way back the window opens at «Salí de» and closes when she gets off', async () => {
    const world = await following('RETURN');
    await world.start();
    await world.gps(-34.95, 1);
    // En la vuelta un destino ajeno pasó cuando el micro sale de ahí («Salí de»), y una casa ajena,
    // cuando nadie tiene que bajar ahí: tampoco quien todavía no subió.
    const start = (await world.view()).trip.timeline;
    expect(start[1]).toEqual({ type: 'OTHER_STOPS', count: 1, passed: 0 });
    expect(start[3]).toEqual({ type: 'OTHER_STOPS', count: 2, passed: 0 });
    await world.mark([['Sol', 'NO_SHOW', 1]]);
    await world.action('depart', 'Club', 1);
    expect((await world.view()).trip.timeline[1]).toEqual({ type: 'OTHER_STOPS', count: 1, passed: 1 });
    const waiting = await world.view();
    expect(waiting.phrase).toBe('El micro todavía no salió de Escuela.');
    expect(waiting.trip).toMatchObject({ inWindow: false, position: null });

    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'BOARDED', 1],
    ]);
    expect((await world.view()).phrase).toBe('Ana subió en Escuela.');
    await world.action('depart', 'Escuela', 2);
    const riding = await world.view();
    expect(riding.phrase).toBe('Ana va camino a casa.');
    // Leo va arriba y Sol no estaba en el club: su casa ya no espera a nadie; Ana no bajó todavía.
    expect(riding.trip.timeline.map((item: { type: string }) => item.type)).toEqual([
      'START',
      'OTHER_STOPS',
      'DESTINATION',
      'OTHER_STOPS',
      'HOME',
    ]);
    expect(riding.trip.timeline[3]).toEqual({ type: 'OTHER_STOPS', count: 2, passed: 1 });
    expect(riding.trip.timeline[4]).toMatchObject({ type: 'HOME', passedAt: null });
    expect(riding.trip).toMatchObject({ inWindow: true, position: { lat: -34.95 } });
    expect(riding.trip.timeline.find((item: { type: string }) => item.type === 'DESTINATION')).toMatchObject({
      passedAt: at(2),
    });

    await world.mark([['Ana', 'DROPPED_OFF', 5]]);
    const home = await world.view();
    expect(home.phrase).toBe('Ana bajó.');
    expect(home.trip).toMatchObject({ inWindow: false, position: null });
    expect(home.trip.timeline.find((item: { type: string }) => item.type === 'HOME')).toMatchObject({
      passedAt: at(5),
    });
  });

  it('[F-04] says when there is no trip yet, when she does not ride, was not there or was left unmarked', async () => {
    const world = await following();
    expect(await world.view()).toEqual({
      passenger: { id: world.ana.id.toString(), firstName: 'Ana' },
      date: '2026-12-16',
      phrase: 'Hoy Ana todavía no tiene viaje.',
      trip: null,
    });
    world.absent(world.ana.id);
    await world.start();
    expect(await world.view()).toMatchObject({ phrase: 'Hoy Ana no viaja.', trip: { inWindow: false } });

    const other = await following();
    await other.start();
    await other.mark([['Ana', 'NO_SHOW', 1]]);
    expect(await other.view()).toMatchObject({ phrase: 'Ana no estaba en la parada.', trip: { inWindow: false } });

    const unmarked = await following();
    await unmarked.start();
    await unmarked.driverClient.post(`/trips/${unmarked.trip().id}/finish`, {});
    expect(await unmarked.view()).toMatchObject({
      phrase: 'Ana quedó sin marcar en este viaje.',
      trip: { status: 'FINISHED', inWindow: false },
    });
  });

  it('[F-05] the authorized person follows the trip too', async () => {
    const world = await following();
    const grandmother = await world.family([world.ana.id], 'AUTHORIZED');
    await world.start();
    expect(await world.view(grandmother)).toMatchObject({
      phrase: 'El micro va a buscar a Ana.',
      trip: { inWindow: true },
    });
  });

  it('[RN-26] [RN-08] [H-06] a family never sees another passenger; the driver and the company do not use this view', async () => {
    const world = await following();
    await world.start();
    const refused = await world.mother.get(`/tracking/passengers/${world.sol.id}`);
    expect(refused.status).toBe(404);
    expect(refused.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    expect((await world.driverClient.get(`/tracking/passengers/${world.ana.id}`)).status).toBe(403);
    expect((await world.client.get(`/tracking/passengers/${world.ana.id}`)).status).toBe(403);
    expect((await world.mother.get('/tracking/passengers/abc')).status).toBe(400);
  });

  it('[F-04] with a finished trip and one in progress today, the family sees the one in progress', async () => {
    const world = await following();
    await world.start();
    const live = world.memory.fullTrips.at(-1)!;
    world.memory.fullTrips.push({
      ...live,
      id: 660_001n,
      clientId: 'later-finished',
      status: 'FINISHED',
      startedAt: new Date('2026-12-16T12:05:00Z'),
      finishedAt: new Date('2026-12-16T12:06:00Z'),
    });
    expect((await world.view()).trip).toMatchObject({ id: live.id.toString(), status: 'IN_PROGRESS' });
    live.status = 'CANCELED';
    expect((await world.view()).trip).toMatchObject({ id: '660001', status: 'FINISHED' });
  });

  describe('cuánto falta (F-07)', () => {
    const point = (stop: { lat: number; lng: number }) => ({ lat: stop.lat, lng: stop.lng });

    it('[F-07] before she gets on, by the streets to her stop; on board, to her destination through the stops still to do', async () => {
      const world = await following();
      await world.start();
      expect((await world.view()).trip.remaining).toBeNull(); // sin GPS todavía
      await world.gps(-34.95, 1);
      const stops = world.trip().stops;
      const at = (name: string) => point(stops.find((one) => one.name === name)!);
      const bus = { lat: -34.95, lng: -56.16 };

      world.distances.requests.length = 0;
      expect((await world.view()).trip.remaining).toEqual({ meters: 1000, minutes: 5, to: 'HOME' });
      expect(world.distances.requests).toEqual([[bus, at('Casa A')]]);

      await world.mark([['Ana', 'BOARDED', 2]]);
      world.distances.requests.length = 0;
      const boarded = await world.view();
      expect(boarded.phrase).toBe('Ana subió.');
      expect(boarded.trip.remaining).toEqual({ meters: 3000, minutes: 15, to: 'DESTINATION' });
      expect(world.distances.requests).toEqual([[bus, at('Casa B'), at('Casa C'), at('Escuela')]]);

      // Leo no estaba y Sol subió: ya no hay nada que hacer antes de la escuela.
      await world.mark([
        ['Leo', 'NO_SHOW', 3],
        ['Sol', 'BOARDED', 4],
      ]);
      world.distances.requests.length = 0;
      expect((await world.view()).trip.remaining).toEqual({ meters: 1000, minutes: 5, to: 'DESTINATION' });
      expect(world.distances.requests).toEqual([[bus, at('Escuela')]]);

      await world.action('arrive', 'Escuela', 6);
      expect((await world.view()).trip.remaining).toBeNull();
    });

    it('[F-07] a stop skipped behind the bus does not count, whether the next one got on or was not there', async () => {
      for (const sol of ['BOARDED', 'NO_SHOW']) {
        const world = await following();
        await world.start();
        await world.gps(-34.95, 1);
        const school = world.trip().stops.find((one) => one.name === 'Escuela')!;
        // Ana subió; en la casa C pasaron por Sol sin parar en la de Leo: la B quedó atrás.
        await world.mark([
          ['Ana', 'BOARDED', 2],
          ['Sol', sol, 3],
        ]);
        world.distances.requests.length = 0;
        await world.view();
        expect(world.distances.requests, sol).toEqual([[{ lat: -34.95, lng: -56.16 }, point(school)]]);
      }
    });

    it('[F-07] on the way to a later destination, the bus goes through the destinations it has not done yet', async () => {
      const world = await following();
      const solFamily = await world.family([world.sol.id]);
      await world.start();
      await world.gps(-34.95, 1);
      const at = (name: string) => point(world.trip().stops.find((one) => one.name === name)!);
      await world.mark([
        ['Ana', 'BOARDED', 2],
        ['Leo', 'BOARDED', 3],
        ['Sol', 'BOARDED', 4],
      ]);
      world.distances.requests.length = 0;
      expect((await world.view(solFamily, world.sol.id)).trip.remaining).toEqual({
        meters: 2000,
        minutes: 10,
        to: 'DESTINATION',
      });
      expect(world.distances.requests).toEqual([[{ lat: -34.95, lng: -56.16 }, at('Escuela'), at('Club')]]);
    });

    it('[F-07] on the way back, a home skipped behind the last one where someone got off does not count', async () => {
      const world = await following('RETURN');
      await world.start();
      await world.gps(-34.95, 1);
      await world.mark([['Sol', 'BOARDED', 1]]);
      await world.action('depart', 'Club', 1);
      await world.mark([
        ['Ana', 'BOARDED', 2],
        ['Leo', 'BOARDED', 2],
      ]);
      await world.action('depart', 'Escuela', 3);
      // Leo bajó en la casa B sin que pasaran por la de Sol, que sigue arriba.
      await world.mark([['Leo', 'DROPPED_OFF', 4]]);
      world.distances.requests.length = 0;
      await world.view();
      const home = world.trip().stops.find((one) => one.name === 'Casa A')!;
      expect(world.distances.requests).toEqual([[{ lat: -34.95, lng: -56.16 }, point(home)]]);
    });

    it('[F-07] on the way back, to her home through the homes where someone still gets off', async () => {
      const world = await following('RETURN');
      await world.start();
      await world.gps(-34.95, 1);
      const stops = world.trip().stops;
      const at = (name: string) => point(stops.find((one) => one.name === name)!);
      await world.mark([
        ['Ana', 'BOARDED', 1],
        ['Leo', 'BOARDED', 1],
      ]);
      expect((await world.view()).trip.remaining).toBeNull(); // todavía no salió de la escuela
      await world.action('depart', 'Escuela', 2);
      world.distances.requests.length = 0;
      const riding = await world.view();
      expect(riding.phrase).toBe('Ana va camino a casa.');
      // Sol no subió en el club: su casa no es parada. Leo baja antes que Ana.
      expect(riding.trip.remaining).toEqual({ meters: 2000, minutes: 10, to: 'HOME' });
      expect(world.distances.requests).toEqual([[{ lat: -34.95, lng: -56.16 }, at('Casa B'), at('Casa A')]]);

      await world.mark([['Leo', 'DROPPED_OFF', 3]]);
      world.distances.requests.length = 0;
      expect((await world.view()).trip.remaining).toEqual({ meters: 1000, minutes: 5, to: 'HOME' });
      expect(world.distances.requests).toEqual([[{ lat: -34.95, lng: -56.16 }, at('Casa A')]]);
    });

    it('[F-07] reuses the count for 30 seconds while the stops to do are the same, even if the bus moved', async () => {
      const world = await following();
      await world.start();
      await world.gps(-34.95, 1);
      world.distances.requests.length = 0;
      await world.view();
      world.distances.minutes = 1;
      await world.gps(-34.96, 2);
      world.clock.advance(29_999);
      expect((await world.view()).trip.remaining).toMatchObject({ minutes: 5 });
      expect(world.distances.requests).toHaveLength(1);

      world.clock.advance(1);
      const later = await world.view();
      expect(later.trip.remaining).toEqual({ meters: 1000, minutes: 1, to: 'HOME' });
      expect(later.phrase).toBe('El micro va a buscar a Ana · llega en un minuto o menos.');
      expect(world.distances.requests).toEqual([
        [{ lat: -34.95, lng: -56.16 }, expect.anything()],
        [{ lat: -34.96, lng: -56.16 }, expect.anything()],
      ]);

      // Otras paradas por hacer: se vuelve a pedir enseguida.
      world.distances.minutes = 2;
      await world.mark([['Ana', 'BOARDED', 3]]);
      expect((await world.view()).trip.remaining).toEqual({ meters: 3000, minutes: 6, to: 'DESTINATION' });
      expect(world.distances.requests).toHaveLength(3);
    });

    it('[F-07] each child of the trip has its own count', async () => {
      const world = await following();
      const leo = world.kids[1]!;
      const leoFamily = await world.family([leo.id]);
      await world.start();
      await world.gps(-34.95, 1);
      world.distances.requests.length = 0;
      expect((await world.view()).phrase).toBe('El micro va a buscar a Ana · llega en unos 5 minutos.');
      expect((await world.view(leoFamily, leo.id)).trip.remaining).toEqual({ meters: 2000, minutes: 10, to: 'HOME' });
      expect(world.distances.requests).toHaveLength(2);
    });

    it('[F-07] rounds the meters and minutes of the whole way', async () => {
      const world = await following();
      await world.start();
      await world.gps(-34.95, 1);
      world.distances.legs = async (points) => points.slice(1).map(() => ({ meters: 700.4, seconds: 89 }));
      expect((await world.view()).trip.remaining).toEqual({ meters: 700, minutes: 1, to: 'HOME' });
      await world.mark([['Ana', 'BOARDED', 2]]);
      expect((await world.view()).trip.remaining).toEqual({ meters: 2101, minutes: 4, to: 'DESTINATION' });
    });
  });
});
