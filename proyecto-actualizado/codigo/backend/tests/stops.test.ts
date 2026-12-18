import { describe, expect, it } from 'vitest';
import { MemoryRouteDistances } from '../src/lib/route-distances';
import { routeMessages } from '../src/services/route-editor';
import { createRouteStops } from '../src/services/route-stops';
import { memoryRepositories } from './helpers/memory-repositories';
import { names, routeWorld, stopsOf } from './helpers/routes';

describe('paradas (R-01, R-06, R-16)', () => {
  const plaza = { name: 'Plaza', addressLine: 'Plaza 1', lat: -34.9, lng: -56.15 };

  /** Un borrador de ida con Tomás (casa A), Leo (B) y Ana (C). */
  async function withStops() {
    const world = await routeWorld();
    const route = await world.draft();
    const [tomas, leo, ana] = [world.child('Tomás', 'A'), world.child('Leo', 'B'), world.child('Ana', 'C')];
    const { body } = await world.assign(route.id, [tomas.id, leo.id, ana.id]);
    const ids = body.stops.map((stop: { id: string }) => stop.id) as [string, string, string];
    return { ...world, path: `/routes/${route.id}`, route, tomas, leo, ana, ids };
  }

  it('[R-01] saves the new order and calculates the times along it', async () => {
    const world = await withStops();
    const { client, path, ids } = world;
    world.distances.minutes = 7;
    const { body } = await client.put(`${path}/stops/order`, { stopIds: [ids[2], ids[0], ids[1]] });
    expect(stopsOf(body)).toEqual(['Casa C 07:00 Ana', 'Casa A 07:07 Tomás', 'Casa B 07:14 Leo']);
    expect(body.destinations[0].estimatedTime).toBe('07:21');
    expect(world.distances.requests.at(-1)!.map((point) => point.lng)).toEqual([-56.14, -56.2, -56.17, -56.1]);
    for (const stopIds of [
      [ids[0], ids[1]],
      [ids[0], ids[1], ids[1]],
      [...ids, ids[0]],
      [ids[0], ids[1], '999999'],
    ]) {
      const refused = await client.put(`${path}/stops/order`, { stopIds });
      expect(refused.status).toBe(400);
      expect(refused.body.error.fields).toEqual({ stopIds: routeMessages.order });
    }
  });

  it('[R-16] creates a stop by hand, where it detours least, for the passengers that board there', async () => {
    const world = await withStops();
    const { client, path, leo, tomas } = world;
    const empty = await client.post(`${path}/stops`, plaza);
    expect(empty.status).toBe(201);
    expect(stopsOf(empty.body)).toEqual(['Casa A 07:00 Tomás', 'Casa B 07:05 Leo', 'Plaza 07:10 ', 'Casa C 07:15 Ana']);
    expect(empty.body.stops[2]).toMatchObject({ ...plaza, manual: true });
    expect(world.memory.changeLog.at(-1)!.after).toMatchObject({
      stops: empty.body.stops.map((stop: { id: string; name: string; addressLine: string }) => ({
        id: stop.id,
        name: stop.name,
        addressLine: stop.addressLine,
      })),
    });

    const fair = { ...plaza, name: 'Feria', lng: -56.16 };
    const { body } = await client.post(`${path}/stops`, { ...fair, passengerIds: [`${leo.id}`] });
    expect(stopsOf(body)).toEqual(['Casa A 07:00 Tomás', 'Feria 07:05 Leo', 'Plaza 07:10 ', 'Casa C 07:15 Ana']);
    // Sigue fija aunque cambie otra cosa del recorrido.
    expect(stopsOf((await client.patch(path, { weekdays: [1, 2] })).body)).toEqual(stopsOf(body));
    // Ese día sube en la parada fija, no en su casa, y por la plaza no se pasa.
    const day = (await client.get(`${path}/day?date=2026-12-14`)).body;
    expect(day.points.map((point: { name: string }) => point.name)).toEqual(['Casa A', 'Feria', 'Casa C', 'Escuela']);

    const stranger = world.child('Eva', 'B');
    const refused = await client.post(`${path}/stops`, { ...plaza, passengerIds: [`${tomas.id}`, `${stranger.id}`] });
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toEqual({ 'passengerIds.1': routeMessages.notOnRoute });
  });

  it('[R-16] a home stop shared with others stays when only some move to the new one', async () => {
    const world = await withStops();
    const bruno = world.child('Bruno', 'A');
    await world.assign(world.route.id, [bruno.id]);
    const { body } = await world.client.post(`${world.path}/stops`, { ...plaza, passengerIds: [`${bruno.id}`] });
    expect(stopsOf(body)).toEqual(['Casa A 07:00 Tomás', 'Casa B 07:05 Leo', 'Plaza 07:10 Bruno', 'Casa C 07:15 Ana']);
    expect(body.stops[0].id).toBe(world.ids[0]);
  });

  it('[R-06] [R-16] moves a stop by hand: it stays there and the times change', async () => {
    const world = await withStops();
    const { client, path, ids } = world;
    const calls = world.distances.requests.length;
    const rows = world.memory.changeLog.length;
    const renamed = await client.patch(`${path}/stops/${ids[1]}`, { name: 'Lo de Leo' });
    expect(renamed.body.stops[1]).toMatchObject({ name: 'Lo de Leo', manual: false, estimatedTime: '07:05' });
    expect(world.memory.changeLog).toHaveLength(rows + 1);
    expect(world.distances.requests).toHaveLength(calls);
    const location = { addressLine: 'Esquina', lat: -34.91, lng: -56.17 };
    const { body } = await client.patch(`${path}/stops/${ids[1]}`, { location });
    expect(body.stops[1]).toMatchObject({ id: ids[1], name: 'Lo de Leo', ...location, manual: true });
    expect(names(body.stops[1].passengers)).toEqual(['Leo']);
    expect(world.distances.requests).toHaveLength(calls + 1);
  });

  it('[R-06] a time set by hand stays until the stops change', async () => {
    const world = await withStops();
    const { client, path, ids } = world;
    const { body } = await client.patch(`${path}/stops/${ids[1]}`, { estimatedTime: '07:09' });
    expect(stopsOf(body)).toEqual(['Casa A 07:00 Tomás', 'Casa B 07:09 Leo', 'Casa C 07:10 Ana']);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'route',
      entityId: BigInt(world.route.id),
      action: 'UPDATE',
      before: { stopId: ids[1], estimatedTime: '07:05' },
      after: { stopId: ids[1], estimatedTime: '07:09' },
    });
    // La vista del día usa esa hora; si cambia la salida, se corre con ella.
    const calls = world.distances.requests.length;
    const day = (await client.get(`${path}/day?date=2026-12-14`)).body;
    expect(day.points[1].estimatedTime).toBe('07:09');
    expect(world.distances.requests).toHaveLength(calls);
    expect(stopsOf((await client.patch(path, { departureTime: '08:00' })).body)[1]).toBe('Casa B 08:09 Leo');
    const order = await client.put(`${path}/stops/order`, { stopIds: ids });
    expect(stopsOf(order.body)[1]).toBe('Casa B 08:05 Leo');

    const early = await client.patch(`${path}/stops/${ids[1]}`, { estimatedTime: '07:59', name: 'No' });
    expect(early.status).toBe(400);
    expect(early.body.error.fields).toEqual({ estimatedTime: routeMessages.stopTime });
    expect((await client.patch(`${path}/stops/${ids[1]}`, { estimatedTime: '08:00' })).status).toBe(200);
    expect((await client.patch(`${path}/stops/999999`, { estimatedTime: '08:30' })).status).toBe(404);
  });

  it('[R-16] [RN-32] only an empty stop can be removed', async () => {
    const world = await withStops();
    const { client, path, ids } = world;
    const refused = await client.delete(`${path}/stops/${ids[0]}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'STOP_NOT_EMPTY', message: routeMessages.stopNotEmpty });
    const { body } = await client.post(`${path}/stops`, plaza);
    const removed = await client.delete(`${path}/stops/${body.stops[2].id}`);
    expect(stopsOf(removed.body)).toEqual(['Casa A 07:00 Tomás', 'Casa B 07:05 Leo', 'Casa C 07:10 Ana']);
    expect((await client.delete(`${path}/stops/999999`)).status).toBe(404);
  });

  it('[R-05] the stops made by hand belong to one way only', async () => {
    const world = await routeWorld();
    const outbound = await world.draft({});
    await world.client.post(`/routes/${outbound.id}/stops`, plaza);
    expect((await world.get(outbound.pairedRouteId!)).stops).toEqual([]);
    const { body } = await world.client.post(`/routes/${outbound.id}/stops`, { ...plaza, name: 'Feria' });
    // Cambiarlas o borrarlas tampoco toca la vuelta, que no las tiene.
    const path = `/routes/${outbound.id}/stops/${body.stops[0].id}`;
    expect((await world.client.patch(path, { name: 'Esquina' })).status).toBe(200);
    expect((await world.client.delete(path)).status).toBe(200);
  });
});

describe('las paradas siguen a los domicilios y al plan (R-02, E-14, E-16, R-09)', () => {
  it('[E-14] [RN-23] when the company accepts an address, the stop moves', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const mother = await world.userWith(['GUARDIAN']);
    const route = await world.draft();
    const [tomas, ana] = [world.child('Tomás', 'A'), world.child('Ana', 'B')];
    memory.addFamily(mother.userId, tomas.id);
    await world.assign(route.id, [tomas.id, ana.id]);
    const before = await world.get(route.id);
    const location = { addressLine: 'Calle nueva', lat: -34.9, lng: -56.12 };
    await world.as(mother).patch(`/addresses/${tomas.address.id}`, { location });
    // Mientras espera, vale la anterior.
    expect(await world.get(route.id)).toEqual(before);
    const change = memory.addressChanges.at(-1)!;
    expect((await client.post(`/addresses/pending-changes/${change.id}/accept`)).status).toBe(200);
    const after = await world.get(route.id);
    expect(stopsOf(after)).toEqual(['Casa B 07:00 Ana', 'Casa A 07:05 Tomás']);
    expect(after.stops[1]).toMatchObject(location);
    expect(after.destinations[0]!.estimatedTime).toBe('07:10');
  });

  it('[E-14] when the company moves it, the stop moves at once; a stop by hand stays', async () => {
    const world = await routeWorld();
    const { client } = world;
    const route = await world.draft();
    const [tomas, ana] = [world.child('Tomás', 'A'), world.child('Ana', 'B')];
    const { body } = await world.assign(route.id, [tomas.id, ana.id]);
    const corner = { addressLine: 'Esquina', lat: -34.9, lng: -56.19 };
    await client.patch(`/routes/${route.id}/stops/${body.stops[0].id}`, { location: corner });
    const location = { addressLine: 'Calle nueva', lat: -34.9, lng: -56.12 };
    for (const kid of [tomas, ana]) await client.patch(`/addresses/${kid.address.id}`, { location });
    const after = await world.get(route.id);
    expect(after.stops.map((stop) => [stop.addressLine, ...names(stop.passengers)])).toEqual([
      ['Esquina', 'Tomás'],
      ['Calle nueva', 'Ana'],
    ]);
  });

  it('[R-09] [R-15] the weekly plan adds the stops it uses and removes the ones it does not', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const route = await world.draft();
    const tomas = world.child('Tomás', 'A');
    await world.assign(route.id, [tomas.id]);
    const granny = memory.addAddress(tomas.familyId, { shortName: 'Abuela', lat: -34.9, lng: -56.13 });
    const entry = (weekday: number) => ({ weekday, direction: 'OUTBOUND', addressId: `${granny.id}` });
    const save = (entries: object[]) => client.put(`/passengers/${tomas.id}/weekly-plan`, { entries });
    expect((await save([entry(2)])).status).toBe(200);
    const both = await world.get(route.id);
    expect(stopsOf(both)).toEqual(['Casa A 07:00 Tomás', 'Abuela 07:05 Tomás']);
    // Es uno solo: no ocupa dos lugares.
    expect(both.occupancy.peak).toBe(1);
    await save([1, 2, 3, 4, 5].map(entry));
    expect(stopsOf(await world.get(route.id))).toEqual(['Abuela 07:00 Tomás']);
  });

  it('[R-09] a home that changes to another one in the same place keeps its stop', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const tomas = world.child('Tomás', 'A');
    const before = (await world.assign(route.id, [tomas.id, world.child('Ana', 'C').id])).body;
    const next = world.memory.addAddress(tomas.familyId, { shortName: 'Al lado', lat: -34.9, lng: -56.2 });
    const entries = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, direction: 'OUTBOUND', addressId: `${next.id}` }));
    await world.client.put(`/passengers/${tomas.id}/weekly-plan`, { entries });
    expect((await world.get(route.id)).stops).toEqual(before.stops);
  });

  it('[R-09] [R-16] who stops using the home of a stop by hand leaves it, and a sibling stays', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const route = await world.draft();
    const tomas = world.child('Tomás', 'A');
    const bruno = world.child('Bruno', 'A', { familyId: tomas.familyId });
    const { body } = await world.assign(route.id, [tomas.id, bruno.id]);
    const corner = { addressLine: 'Esquina', lat: -34.9, lng: -56.19 };
    await client.patch(`/routes/${route.id}/stops/${body.stops[0].id}`, { location: corner });
    const granny = memory.addAddress(tomas.familyId, { shortName: 'Abuela', lat: -34.9, lng: -56.13 });
    const entries = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, direction: 'OUTBOUND', addressId: `${granny.id}` }));
    await client.put(`/passengers/${tomas.id}/weekly-plan`, { entries });
    expect(stopsOf(await world.get(route.id))).toEqual(['Casa A 07:00 Bruno', 'Abuela 07:05 Tomás']);
  });

  it('[E-15] [R-14] the stops follow the destination of the passenger', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const tomas = world.child('Tomás', 'A');
    await world.assign(route.id, [tomas.id]);
    const patch = (body: object) => world.client.patch(`/passengers/${tomas.id}`, body);
    await patch({ destinationId: `${world.club.id}` });
    expect((await world.get(route.id)).stops).toEqual([]);
    await patch({ destinationId: `${world.school.id}` });
    expect(stopsOf(await world.get(route.id))).toEqual(['Casa A 07:00 Tomás']);
  });

  it('[E-16] a deactivated passenger leaves every route and its stops', async () => {
    const world = await routeWorld();
    const both = [await world.draft(), await world.draft()];
    const [tomas, ana] = [world.child('Tomás', 'A'), world.child('Ana', 'C')];
    for (const route of both) await world.assign(route.id, [tomas.id, ana.id]);
    expect((await world.client.delete(`/passengers/${tomas.id}`)).status).toBe(204);
    for (const route of both) {
      const after = await world.get(route.id);
      expect(stopsOf(after)).toEqual(['Casa C 07:00 Ana']);
      expect(after.passengerCount).toBe(1);
    }
  });
});

describe('un día del recorrido (R-15, RN-27, RN-41)', () => {
  it('[R-15] [R-10] only who rides that day, with how many are on board in each leg', async () => {
    const world = await routeWorld();
    const { client, memory, club, school } = world;
    const route = await world.draft({ roundTrip: false }, [school, club]);
    await client.patch(`/routes/${route.id}`, { vehicleId: `${world.vehicle.id}` });
    const [tomas, leo, ana] = [world.child('Tomás', 'A'), world.child('Leo', 'B'), world.child('Ana', 'C')];
    const entry = { weekday: 3, direction: 'OUTBOUND' as const, addressId: leo.address.id, destinationId: club.id };
    memory.weeklyPlans.push({ passengerId: leo.id, entries: [entry] });
    await world.assign(route.id, [tomas.id, leo.id, ana.id]);
    const assignment = memory.assignments.find((one) => one.passengerId === ana.id)!;
    assignment.startDate = '2026-12-17';
    const day = async (date: string) => (await client.get(`/routes/${route.id}/day?date=${date}`)).body;
    // Ese día no pasa por todos lados: sus horas se calculan aparte.
    world.distances.minutes = 7;

    const wednesday = await day('2026-12-16');
    expect(wednesday).toMatchObject({ date: '2026-12-16', operates: true, departureTime: '07:00' });
    const seen = wednesday.points.map(
      (point: { name: string; estimatedTime: string; passengers: { firstName: string }[]; onBoard: number }) => [
        point.name,
        point.estimatedTime,
        names(point.passengers).join('+'),
        point.onBoard,
      ],
    );
    expect(seen).toEqual([
      ['Casa A', '07:00', 'Tomás', 1],
      ['Casa B', '07:07', 'Leo', 2],
      ['Escuela', '07:14', 'Tomás', 1],
      ['Club', '07:21', 'Leo', 0],
    ]);
    expect(wednesday.occupancy).toEqual({ peak: 2, seats: 2, overCapacity: false });
    expect(wednesday.points[0]).toEqual({
      type: 'STOP',
      id: expect.any(String),
      name: 'Casa A',
      addressLine: 'Calle A',
      lat: -34.9,
      lng: -56.2,
      estimatedTime: '07:00',
      onBoard: 1,
      passengers: [{ id: `${tomas.id}`, firstName: 'Tomás', lastName: 'Pérez', absent: false }],
    });
    expect(wednesday.points[2]).toMatchObject({ type: 'DESTINATION', id: `${school.id}` });

    const thursday = await day('2026-12-17');
    const stops = thursday.points.map((point: { name: string }) => point.name);
    expect(stops).toEqual(['Casa A', 'Casa B', 'Casa C', 'Escuela']);
    expect(thursday.occupancy).toEqual({ peak: 3, seats: 2, overCapacity: true });
    assignment.endDate = '2026-12-17';
    expect((await day('2026-12-17')).occupancy.peak).toBe(3);
    expect((await day('2026-12-18')).occupancy.peak).toBe(2);
    expect(await day('2026-12-19')).toMatchObject({ operates: false, points: [], occupancy: { peak: 0 } });
  });

  it('[RN-27] [RN-41] an address only for that date moves the stop that day, and an absence frees the seat', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const route = await world.draft();
    const [tomas, ana] = [world.child('Tomás', 'A'), world.child('Ana', 'C')];
    await world.assign(route.id, [tomas.id, ana.id]);
    const granny = memory.addAddress(tomas.familyId, { shortName: 'Abuela', lat: -34.9, lng: -56.12 });
    const date = '2026-12-16';
    const change = { passengerId: tomas.id, addressId: granny.id, date, canceled: false };
    memory.addressesByDate.push({ ...change, direction: 'OUTBOUND' });
    memory.absences.push({ passengerId: ana.id, direction: 'BOTH', from: date, to: date });
    world.distances.minutes = 7;
    const { body } = await client.get(`/routes/${route.id}/day?date=${date}`);
    const seen = body.points.map(
      (point: {
        name: string;
        id: string | null;
        estimatedTime: string;
        onBoard: number;
        passengers: { firstName: string; absent: boolean }[];
      }) => [
        point.name,
        point.id === null,
        point.estimatedTime,
        point.onBoard,
        point.passengers.map((one) => `${one.firstName} ${one.absent}`),
      ],
    );
    expect(seen).toEqual([
      ['Casa C', false, '07:00', 0, ['Ana true']],
      ['Abuela', true, '07:07', 1, ['Tomás false']],
      ['Escuela', false, '07:14', 0, ['Ana true', 'Tomás false']],
    ]);
    // El recorrido de siempre no cambió.
    expect(stopsOf(await world.get(route.id))).toEqual(['Casa A 07:00 Tomás', 'Casa C 07:05 Ana']);
  });
});

describe('horas con dos cambios a la vez (R-06)', () => {
  it('[RN-31] locks the routes always in the same order, so two changes never wait for each other', async () => {
    const memory = memoryRepositories();
    const company = memory.createCompany();
    const home = { name: 'Casa', addressLine: 'Calle', lat: -34.8, lng: -56.1, manual: true };
    const scope = { companyId: company.id };
    const { repositories } = memory;
    const locked: bigint[] = [];
    const routes = {
      ...repositories.routes,
      lock: async (_scope: typeof scope, id: bigint) => void locked.push(id),
    };
    const stops = createRouteStops({
      ...repositories,
      routes,
      clock: () => new Date(),
      distances: new MemoryRouteDistances(),
    });
    const ids = [1, 2, 3].map(() => memory.addRoute(company.id, null).id);
    for (const id of ids) await repositories.routes.createStop(scope, id, home, new Date());
    const [a, b, c] = ids as [bigint, bigint, bigint];
    const arrange = (order: bigint[]) => repositories.transactions.run((tx) => stops.arrange(scope, order, tx));
    await arrange([c, a, b]);
    await arrange([a, b, c]);
    expect(locked).toEqual([a, b, c, a, b, c]);
  });

  it('[R-06] the times of a path that changed meanwhile, or of a deleted route, are not saved', async () => {
    const memory = memoryRepositories();
    const { repositories } = memory;
    const company = memory.createCompany();
    const scope = { companyId: company.id };
    const school = memory.addDestination(company.id);
    const route = memory.addRoute(company.id, null, 'Ida', {
      destinations: [{ destinationId: school.id, entryTime: null, departureTime: null, minutes: 0 }],
    });
    const place = { name: 'Casa', addressLine: 'Calle', lat: -34.8, lng: -56.1, manual: true };
    const stopId = await repositories.routes.createStop(scope, route.id, place, new Date());
    /** Lo que hace otra persona mientras contesta el mapa. */
    let meanwhile = async () => {};
    const distances = new MemoryRouteDistances();
    const stops = createRouteStops({
      ...repositories,
      clock: () => new Date(),
      distances: {
        async legs(points) {
          await meanwhile();
          return distances.legs(points);
        },
      },
    });
    const calculate = () => stops.keepingTimes(scope, async () => ({ result: 'ok', moved: [route.id] }));
    meanwhile = () => repositories.routes.updateStop(scope, stopId, { lat: -34.7 });
    expect(await calculate()).toBe('ok');
    expect(route.destinations[0]!.minutes).toBe(0);
    meanwhile = async () => {};
    await calculate();
    expect(route.destinations[0]!.minutes).toBe(5);
    meanwhile = async () => void memory.routes.pop();
    expect(await calculate()).toBe('ok');
    expect(await calculate()).toBe('ok');
    expect(distances.requests).toHaveLength(3);
  });
});
