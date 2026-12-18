import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { routeMessages } from '../src/services/route-editor';
import { names, routeWorld, stopsOf } from './helpers/routes';

type World = Awaited<ReturnType<typeof routeWorld>>;
const logsOf = (world: World, entity: string) => world.memory.changeLog.filter((one) => one.entity === entity);

describe('asistente y borrador (R-04, R-05)', () => {
  it('[R-04] [R-05] creates an outbound and a return draft, linked and with suggested days and times', async () => {
    const world = await routeWorld();
    const created = await world.client.post('/routes', { name: 'Escuela 1' });
    expect(created.status).toBe(201);
    const back = await world.get(created.body.pairedRouteId);
    expect(created.body).toEqual({
      id: expect.any(String),
      name: 'Escuela 1 (ida)',
      direction: 'OUTBOUND',
      weekdays: [1, 2, 3, 4, 5],
      departureTime: '07:00',
      status: 'DRAFT',
      wizardStep: 1,
      pairedRouteId: back.id,
      vehicle: null,
      driver: null,
      destinations: [],
      passengerCount: 0,
      createdAt: '2026-12-16T12:00:00.000Z',
      stops: [],
      withoutStop: [],
      occupancy: { peak: 0, seats: null, overCapacity: false },
    });
    expect(back).toMatchObject({
      name: 'Escuela 1 (vuelta)',
      direction: 'RETURN',
      departureTime: '12:00',
      status: 'DRAFT',
      pairedRouteId: created.body.id,
    });
    const log = logsOf(world, 'route');
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({
      action: 'CREATE',
      companyId: world.company.id,
      userId: world.admin.userId,
      entityId: BigInt(created.body.id),
      after: { name: 'Escuela 1 (ida)', status: 'DRAFT', destinations: [], stops: [], vehicleId: null, driverId: null },
    });
  });

  it('[R-04] creates only one way when asked', async () => {
    const world = await routeWorld();
    const { body } = await world.client.post('/routes', { roundTrip: false, direction: 'RETURN' });
    expect(body).toMatchObject({ name: 'Recorrido nuevo', direction: 'RETURN', pairedRouteId: null });
    expect(world.memory.routes).toHaveLength(1);
  });

  it('[R-05] while both are drafts, what changes in the outbound is copied to the return, reversed', async () => {
    const world = await routeWorld();
    const { client, school, club, vehicle, driver } = world;
    const outbound = await world.draft({ name: 'R' }, [school, club]);
    const tomas = world.child('Tomás', 'A');
    const ana = world.child('Ana', 'C');
    const onlyOut = world.child('Leo', 'B', { ridesReturn: false });
    await client.patch(`/routes/${outbound.id}`, {
      name: 'Mañana',
      departureTime: '06:30',
      weekdays: [5, 1, 1],
      vehicleId: vehicle.id.toString(),
      driverId: driver.userId.toString(),
      wizardStep: 3,
    });
    const assigned = await world.assign(outbound.id, [tomas.id, ana.id, onlyOut.id]);
    expect(assigned.status).toBe(200);
    expect(assigned.body).toMatchObject({ name: 'Mañana', weekdays: [1, 5], wizardStep: 3, passengerCount: 3 });
    expect(stopsOf(assigned.body)).toEqual(['Casa A 06:30 Tomás', 'Casa B 06:35 Leo', 'Casa C 06:40 Ana']);

    const back = await world.get(outbound.pairedRouteId!);
    expect(back).toMatchObject({
      name: 'R (vuelta)',
      departureTime: '12:00',
      weekdays: [1, 5],
      wizardStep: 1,
      // Leo no viaja en la vuelta: no está en ella.
      passengerCount: 2,
      withoutStop: [],
      vehicle: { id: vehicle.id.toString(), seats: 2 },
      driver: { id: driver.userId.toString() },
    });
    expect(back.destinations.map((one) => [one.name, one.estimatedTime])).toEqual([
      ['Club', '12:00'],
      ['Escuela', '12:05'],
    ]);
    expect(stopsOf(back)).toEqual(['Casa C 12:10 Ana', 'Casa A 12:15 Tomás']);

    // El orden también se da vuelta.
    const [a, b, c] = assigned.body.stops.map((stop: { id: string }) => stop.id);
    const ordered = await client.put(`/routes/${outbound.id}/stops/order`, { stopIds: [c, a, b] });
    expect(stopsOf(ordered.body)).toEqual(['Casa C 06:30 Ana', 'Casa A 06:35 Tomás', 'Casa B 06:40 Leo']);
    expect(stopsOf(await world.get(back.id))).toEqual(['Casa A 12:10 Tomás', 'Casa C 12:15 Ana']);

    // Cambiar a alguien que no viaja en la vuelta no la toca.
    const leo = `/routes/${outbound.id}/passengers/${onlyOut.id}`;
    expect((await client.patch(leo, { endDate: '2026-12-31' })).status).toBe(200);
    expect((await client.delete(leo)).status).toBe(200);
    await client.delete(`/routes/${outbound.id}/passengers/${tomas.id}`);
    expect(stopsOf(await world.get(back.id))).toEqual(['Casa C 12:10 Ana']);
  });

  it('[R-05] what changes in the return stays there', async () => {
    const world = await routeWorld();
    const outbound = await world.draft({});
    const id = outbound.pairedRouteId!;
    await world.client.patch(`/routes/${id}`, { weekdays: [6], departureTime: '13:00' });
    const onlyBack = world.child('Leo', 'B', { ridesOutbound: false });
    expect(stopsOf((await world.assign(id, [onlyBack.id])).body)).toEqual(['Casa B 13:05 Leo']);
    expect(await world.get(outbound.id)).toEqual(outbound);
  });

  it('[R-04] [R-05] confirms both ways together, and from then on each one is on its own', async () => {
    const world = await routeWorld();
    const { client, vehicle, driver } = world;
    const outbound = await world.draft({});
    const defaults = { vehicleId: vehicle.id.toString(), driverId: driver.userId.toString() };
    await client.patch(`/routes/${outbound.id}`, defaults);
    const onlyOut = world.child('Leo', 'B', { ridesReturn: false });
    await world.assign(outbound.id, [onlyOut.id]);
    // La vuelta quedó sin pasajeros: no se confirma ninguna.
    const refused = await client.post(`/routes/${outbound.id}/confirm`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({
      code: 'ROUTE_INCOMPLETE',
      message: routeMessages.incomplete,
      fields: { 'return.passengers': routeMessages.missing.passengers },
    });
    expect((await world.get(outbound.id)).status).toBe('DRAFT');

    await world.assign(outbound.id, [world.child('Ana', 'C').id]);
    const confirmed = await client.post(`/routes/${outbound.id}/confirm`);
    expect(confirmed.body).toMatchObject({ status: 'ACTIVE', wizardStep: null });
    expect(await world.get(outbound.pairedRouteId!)).toMatchObject({ status: 'ACTIVE', wizardStep: null });
    const twice = await client.post(`/routes/${outbound.id}/confirm`);
    expect(twice.status).toBe(409);
    expect(twice.body.error).toEqual({ code: 'ROUTE_NOT_DRAFT', message: routeMessages.notDraft });

    await client.patch(`/routes/${outbound.id}`, { weekdays: [1], wizardStep: 2 });
    expect(await world.get(outbound.id)).toMatchObject({ weekdays: [1], wizardStep: null });
    expect(await world.get(outbound.pairedRouteId!)).toMatchObject({ weekdays: [1, 2, 3, 4, 5] });
  });

  it('[R-05] an outbound draft does not touch a return that is already confirmed', async () => {
    const world = await routeWorld();
    const outbound = await world.draft({});
    world.memory.routes.find((one) => one.id === BigInt(outbound.pairedRouteId!))!.status = 'ACTIVE';
    await world.client.patch(`/routes/${outbound.id}`, { weekdays: [1] });
    expect((await world.get(outbound.pairedRouteId!)).weekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it('[R-05] a confirmed outbound does not touch a return that is still a draft', async () => {
    const world = await routeWorld();
    const outbound = await world.draft({});
    world.memory.routes.find((one) => one.id === BigInt(outbound.id))!.status = 'ACTIVE';
    await world.client.patch(`/routes/${outbound.id}`, { weekdays: [1] });
    expect((await world.get(outbound.pairedRouteId!)).weekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it('[R-05] [R-06] renaming a draft with its return does not calculate the times again', async () => {
    const world = await routeWorld();
    const outbound = await world.draft({});
    await world.assign(outbound.id, [world.child('Ana', 'C').id]);
    const calls = world.distances.requests.length;
    await world.client.patch(`/routes/${outbound.id}`, { name: 'Nuevo' });
    expect(world.distances.requests).toHaveLength(calls);
  });

  it('[R-04] says everything that is missing to confirm', async () => {
    const world = await routeWorld();
    const draft = await world.draft({ roundTrip: false }, []);
    const { body } = await world.client.post(`/routes/${draft.id}/confirm`);
    expect(body.error.fields).toEqual(routeMessages.missing);
    // Una parada vacía no alcanza.
    const place = { name: 'Plaza', addressLine: 'Calle 1', lat: -34.9, lng: -56.15 };
    await world.client.post(`/routes/${draft.id}/stops`, place);
    expect((await world.client.post(`/routes/${draft.id}/confirm`)).body.error.fields.passengers).toBeDefined();
  });

  it('[RN-32] deletes a draft with its return, and refuses a route with trips', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const outbound = await world.draft({});
    await world.assign(outbound.id, [world.child('Ana', 'C').id]);
    const stored = memory.routes.find((one) => one.id === BigInt(outbound.pairedRouteId!))!;
    stored.used = true;
    const refused = await client.delete(`/routes/${outbound.id}`);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'ROUTE_IN_USE', message: routeMessages.used });
    expect(memory.routes).toHaveLength(2);
    stored.used = false;
    expect((await client.delete(`/routes/${outbound.id}`)).status).toBe(204);
    expect([memory.routes, memory.stops, memory.assignments]).toEqual([[], [], []]);
    expect(logsOf(world, 'route').at(-1)).toMatchObject({
      action: 'DEACTIVATE',
      before: { name: 'Recorrido nuevo (vuelta)' },
      after: { deleted: true },
    });

    // Borrar la vuelta deja la ida sola.
    const again = await world.draft({});
    expect((await client.delete(`/routes/${again.pairedRouteId}`)).status).toBe(204);
    expect(await world.get(again.id)).toMatchObject({ pairedRouteId: null, status: 'DRAFT' });
  });
});

describe('datos del recorrido (R-06, R-07, R-12, R-17)', () => {
  it('[R-17] [A-11] the company sees every route, the driver only their own', async () => {
    const world = await routeWorld();
    const { memory, company, driver, school, client } = world;
    const mine = memory.addRoute(company.id, driver.userId, 'Mío', { departureTime: '12:00' });
    const early = memory.addRoute(company.id, null, 'Temprano', { weekdays: [6], status: 'INACTIVE' });
    memory.addRoute(world.other.id, driver.userId, 'De otra empresa');
    early.destinations = [{ destinationId: school.id, entryTime: null, departureTime: null, minutes: 0 }];
    const list = async (query = '', user = world.admin) =>
      (await world.as(user).get(`/routes${query}`)).body.data.map((one: { name: string }) => one.name);
    expect((await client.get('/routes')).body.total).toBe(2);
    expect(await list()).toEqual(['Temprano', 'Mío']);
    expect(await list('?status=ACTIVE')).toEqual(['Mío']);
    expect(await list('?weekday=6')).toEqual(['Temprano']);
    expect(await list(`?destinationId=${school.id}`)).toEqual(['Temprano']);
    expect(await list(`?driverId=${driver.userId}`)).toEqual(['Mío']);
    expect(await list('?page=2&pageSize=1')).toEqual(['Mío']);
    // El conductor no elige de quién ver.
    expect(await list(`?driverId=${world.admin.userId}`, driver)).toEqual(['Mío']);
    const asDriver = world.as(driver);
    for (const path of ['', '/day?date=2026-12-16']) {
      expect((await asDriver.get(`/routes/${mine.id}${path}`)).status).toBe(200);
      expect((await asDriver.get(`/routes/${early.id}${path}`)).status).toBe(404);
    }
  });

  it('[RN-08] a route of another company does not exist', async () => {
    const world = await routeWorld();
    const { client } = world;
    const foreign = world.memory.addRoute(world.other.id, null);
    const path = `/routes/${foreign.id}`;
    const place = { name: 'X', addressLine: 'Y', lat: 1, lng: 1 };
    const responses = [
      await client.get(path),
      await client.get(`${path}/day?date=2026-12-16`),
      await client.get(`${path}/passengers`),
      await client.patch(path, { name: 'X' }),
      await client.put(`${path}/destinations`, { destinations: [{ destinationId: world.school.id.toString() }] }),
      await client.post(`${path}/passengers`, { passengerIds: ['1'] }),
      await client.patch(`${path}/passengers/1`, { endDate: null }),
      await client.delete(`${path}/passengers/1`),
      await client.put(`${path}/stops/order`, { stopIds: ['1'] }),
      await client.post(`${path}/stops`, place),
      await client.patch(`${path}/stops/1`, { name: 'X' }),
      await client.delete(`${path}/stops/1`),
      await client.post(`${path}/confirm`),
      await client.post(`${path}/activate`),
      await client.post(`${path}/deactivate`),
      await client.delete(path),
    ];
    expect(responses.map((response) => response.status)).toEqual(responses.map(() => 404));
    expect(foreign.name).toBe('Ida escuela');
  });

  it('[R-07] the vehicle and the driver have to be active ones of the company', async () => {
    const world = await routeWorld();
    const { client, memory, vehicle, driver } = world;
    const route = await world.draft();
    const path = `/routes/${route.id}`;
    const foreign = memory.addVehicle(world.other.id, null);
    const off = memory.addVehicle(world.company.id, null, { active: false });
    for (const vehicleId of [foreign.id, off.id]) {
      const refused = await client.patch(path, { vehicleId: `${vehicleId}`, driverId: `${world.admin.userId}` });
      expect(refused.status).toBe(400);
      expect(refused.body.error.fields).toEqual({ vehicleId: routeMessages.vehicle, driverId: routeMessages.driver });
    }
    const chosen = { vehicleId: `${vehicle.id}`, driverId: `${driver.userId}` };
    expect((await client.patch(path, chosen)).body).toMatchObject({
      vehicle: { id: chosen.vehicleId, licensePlate: vehicle.licensePlate, seats: 2 },
      driver: { id: chosen.driverId },
    });
    expect(memory.changeLog.at(-1)).toMatchObject({ after: chosen });
    // Sigue con los que tenía, aunque se hayan desactivado.
    vehicle.active = false;
    memory.members.find((one) => one.userId === driver.userId)!.status = 'INACTIVE';
    expect((await client.patch(path, { ...chosen, name: 'Otro' })).body.name).toBe('Otro');
    expect((await client.patch(path, { vehicleId: null, driverId: null })).body).toMatchObject({
      vehicle: null,
      driver: null,
    });
  });

  it('[RN-71] a change leaves one row in the log, and saving the same leaves none', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const before = world.memory.changeLog.length;
    await world.client.patch(`/routes/${route.id}`, { name: 'Nuevo' });
    expect(world.memory.changeLog.slice(before)).toEqual([
      expect.objectContaining({
        entity: 'route',
        entityId: BigInt(route.id),
        action: 'UPDATE',
        before: expect.objectContaining({ name: 'Recorrido nuevo' }),
        after: expect.objectContaining({ name: 'Nuevo' }),
      }),
    ]);
    expect(world.memory.changeLog.at(-1)).not.toHaveProperty('passengerId');
    await world.client.patch(`/routes/${route.id}`, { name: 'Nuevo' });
    expect(world.memory.changeLog).toHaveLength(before + 1);
  });

  it('[R-12] keeps the destinations in order, with their times, and only active ones of the company', async () => {
    const world = await routeWorld();
    const { client, memory, school, club } = world;
    const route = await world.draft({ roundTrip: false }, []);
    const path = `/routes/${route.id}/destinations`;
    const put = (...ids: bigint[]) => client.put(path, { destinations: ids.map((id) => ({ destinationId: `${id}` })) });
    const foreign = memory.addDestination(world.other.id);
    const off = memory.addDestination(world.company.id, 'Viejo', false);
    const refused = await put(foreign.id, school.id, off.id);
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toEqual({
      'destinations.0.destinationId': routeMessages.destination,
      'destinations.2.destinationId': routeMessages.destination,
    });
    const times = { entryTime: '07:45', departureTime: '12:15' };
    const place = { addressLine: 'Calle 1', lat: -34.9 };
    const saved = await client.put(path, {
      destinations: [{ destinationId: `${club.id}`, ...times }, { destinationId: `${school.id}` }],
    });
    const noTimes = { entryTime: null, departureTime: null };
    expect(saved.body.destinations).toEqual([
      { id: `${club.id}`, name: 'Club', ...place, lng: -56.08, ...times, estimatedTime: '07:00' },
      { id: `${school.id}`, name: 'Escuela', ...place, lng: -56.1, ...noTimes, estimatedTime: '07:05' },
    ]);
    expect(logsOf(world, 'route').at(-1)!.after).toMatchObject({
      destinations: [
        { id: `${club.id}`, ...times },
        { id: `${school.id}`, ...noTimes },
      ],
    });
    // Puede seguir con uno que se desactivó, pero no sumar otro.
    club.active = false;
    expect((await put(club.id)).status).toBe(200);
    expect((await put(off.id)).body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { 'destinations.0.destinationId': routeMessages.destination },
    });
  });

  it('[R-13] a passenger whose destination leaves the route stays assigned, without a stop', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    await world.assign(route.id, [world.child('Tomás', 'A').id, world.child('Ana', 'C').id]);
    const { body } = await world.client.put(`/routes/${route.id}/destinations`, {
      destinations: [{ destinationId: `${world.club.id}` }],
    });
    expect(names(body.withoutStop).sort()).toEqual(['Ana', 'Tomás']);
    expect(body).toMatchObject({ stops: [], passengerCount: 2, occupancy: { peak: 0 } });
  });

  it('[R-17] deactivates and activates again, but not a draft', async () => {
    const world = await routeWorld();
    const { client, memory, company } = world;
    const route = memory.addRoute(company.id, null);
    const path = `/routes/${route.id}`;
    await client.patch(path, { name: 'En uso' });
    expect(memory.changeLog.at(-1)).toMatchObject({ action: 'UPDATE', after: { name: 'En uso' } });
    expect((await client.post(`${path}/deactivate`)).body.status).toBe('INACTIVE');
    expect(memory.changeLog.at(-1)).toMatchObject({ action: 'DEACTIVATE', after: { status: 'INACTIVE' } });
    await client.patch(path, { name: 'Otro' });
    expect(memory.changeLog.at(-1)).toMatchObject({ action: 'UPDATE' });
    expect((await client.post(`${path}/activate`)).body.status).toBe('ACTIVE');
    expect(memory.changeLog.at(-1)).toMatchObject({ action: 'UPDATE' });
    const rows = memory.changeLog.length;
    await client.post(`${path}/activate`);
    expect(memory.changeLog).toHaveLength(rows);
    const draft = await world.draft();
    for (const action of ['activate', 'deactivate']) {
      const refused = await client.post(`/routes/${draft.id}/${action}`);
      expect(refused.status).toBe(409);
      expect(refused.body.error).toEqual({ code: 'ROUTE_DRAFT', message: routeMessages.draft });
    }
  });

  it('[R-06] [R-14] moving a destination on the map calculates the times again; renaming it does not', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    await world.assign(route.id, [world.child('Tomás', 'A').id]);
    const { requests } = world.distances;
    const calls = requests.length;
    await world.client.patch(`/destinations/${world.school.id}`, { name: 'Liceo' });
    expect(requests).toHaveLength(calls);
    const place = { addressLine: 'Calle 2', lat: -34.91, lng: -56.11 };
    await world.client.patch(`/destinations/${world.school.id}`, place);
    expect(requests.slice(calls)).toEqual([
      [
        { lat: -34.9, lng: -56.2 },
        { lat: -34.91, lng: -56.11 },
      ],
    ]);
    await world.client.patch(`/destinations/${world.club.id}`, place);
    expect(requests).toHaveLength(calls + 1);
  });
});

describe('pasajeros del recorrido (R-02, R-04, R-08, R-10)', () => {
  it('[R-02] [RN-31] adds the stops where they detour least, and shares one between near addresses', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const [ana, tomas, leo] = [world.child('Ana', 'C'), world.child('Tomás', 'A'), world.child('Leo', 'B')];
    const bruno = world.child('Bruno', 'A');
    // A unos 22 metros de lo de Tomás.
    Object.assign(world.memory.addresses.at(-1)!, { lat: -34.9002 });
    await world.assign(route.id, [ana.id]);
    const { body } = await world.assign(route.id, [tomas.id, leo.id, bruno.id, ana.id]);
    expect(body.withoutStop).toEqual([]);
    // Sin vehículo no se sabe si entran.
    expect(body.occupancy).toEqual({ peak: 4, seats: null, overCapacity: false });
    expect(stopsOf(body)).toEqual(['Casa A 07:00 Bruno+Tomás', 'Casa B 07:05 Leo', 'Casa C 07:10 Ana']);
    expect(body.stops[1]).toMatchObject({ addressLine: 'Calle B', lat: -34.9, lng: -56.17, manual: false });
    expect(body.destinations[0].estimatedTime).toBe('07:15');
    // Ana ya estaba: sigue con una sola asignación.
    expect(body.passengerCount).toBe(4);
    const log = logsOf(world, 'route_assignment');
    expect(log).toHaveLength(4);
    expect(log[0]).toMatchObject({
      action: 'CREATE',
      passengerId: ana.id,
      entityId: world.memory.assignments[0]!.id,
      after: { routeId: route.id, startDate: null, endDate: null },
    });
  });

  it('[R-10] [RN-34] warns when there are more passengers than seats, on the fullest day', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const route = await world.draft();
    await client.patch(`/routes/${route.id}`, { vehicleId: `${world.vehicle.id}` });
    const [ana, tomas, leo] = [world.child('Ana', 'C'), world.child('Tomás', 'A'), world.child('Leo', 'B')];
    const two = (await world.assign(route.id, [ana.id, tomas.id])).body;
    expect(two.occupancy).toEqual({ peak: 2, seats: 2, overCapacity: false });
    const { body } = await world.assign(route.id, [leo.id]);
    expect(body.occupancy).toEqual({ peak: 3, seats: 2, overCapacity: true });
    // Los miércoles Leo va al club: ese día son menos, pero se muestra el más lleno.
    const plan = {
      weekday: 3,
      direction: 'OUTBOUND' as const,
      addressId: leo.address.id,
      destinationId: world.club.id,
    };
    memory.weeklyPlans.push({ passengerId: leo.id, entries: [plan] });
    expect((await world.get(route.id)).occupancy.peak).toBe(3);
    // Quien ya terminó no ocupa lugar; el último día todavía sí (hoy es 16).
    const assignment = memory.assignments.find((one) => one.passengerId === leo.id)!;
    assignment.endDate = '2026-12-16';
    expect((await world.get(route.id)).occupancy.peak).toBe(3);
    assignment.endDate = '2026-12-15';
    expect((await world.get(route.id)).occupancy.peak).toBe(2);
  });

  it('[RN-22] [R-04] adds none if one is not ready or does not ride, and says why', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const ready = world.child('Ana', 'C');
    const waiting = world.child('Leo', 'B', { status: 'WAITING_FOR_FAMILY' });
    const back = world.child('Eva', 'B', { ridesOutbound: false });
    const elsewhere = world.child('Teo', 'B', { destinationId: world.club.id });
    const refused = await world.assign(route.id, [ready.id, waiting.id, back.id, elsewhere.id]);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({
      code: 'PASSENGER_NOT_ASSIGNABLE',
      message: routeMessages.notAssignable,
      fields: {
        'passengerIds.1': routeMessages.notReady,
        'passengerIds.2': routeMessages.doesNotRide,
        'passengerIds.3': routeMessages.doesNotRide,
      },
    });
    expect(world.memory.assignments).toEqual([]);
    const foreign = world.memory.addPassenger(world.other.id, { status: 'READY' });
    const unknown = await world.assign(route.id, [waiting.id, foreign.id]);
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.fields).toEqual({ 'passengerIds.1': routeMessages.passenger });
  });

  it('[R-08] keeps the dates of each passenger and checks they are in order', async () => {
    const world = await routeWorld();
    const { client } = world;
    const route = await world.draft();
    const ana = world.child('Ana', 'C');
    await world.assign(route.id, [ana.id], { startDate: '2026-12-10', endDate: '2026-12-15' });
    const path = `/routes/${route.id}/passengers`;
    const passenger = { id: `${ana.id}`, firstName: 'Ana', lastName: 'Pérez' };
    const list = async () => (await client.get(path)).body;
    expect(await list()).toEqual({
      data: [{ passenger, startDate: '2026-12-10', endDate: '2026-12-15' }],
      total: 1,
    });
    // Ya terminó (hoy es 16): volver a sumarla la deja con las fechas nuevas.
    await world.assign(route.id, [ana.id], { startDate: '2026-12-16', endDate: '2026-12-16' });
    expect((await list()).data).toEqual([{ passenger, startDate: '2026-12-16', endDate: '2026-12-16' }]);
    expect(logsOf(world, 'route_assignment').at(-1)).toMatchObject({
      action: 'UPDATE',
      passengerId: ana.id,
      before: { routeId: route.id, startDate: '2026-12-10', endDate: '2026-12-15' },
      after: { routeId: route.id, startDate: '2026-12-16', endDate: '2026-12-16' },
    });
    // Termina hoy: todavía está, sigue como estaba.
    await world.assign(route.id, [ana.id]);
    expect((await list()).data[0].endDate).toBe('2026-12-16');

    const wrong = await client.patch(`${path}/${ana.id}`, { startDate: '2026-12-17' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields).toEqual({ endDate: routeMessages.dates });
    expect((await client.patch(`${path}/${ana.id}`, { endDate: null })).status).toBe(200);
    expect((await list()).data[0]).toMatchObject({ startDate: '2026-12-16', endDate: null });
    // Sin fin, volver a sumarla tampoco la cambia.
    await world.assign(route.id, [ana.id], { endDate: '2027-01-01' });
    expect((await list()).data[0].endDate).toBeNull();
    expect((await client.patch(`${path}/${ana.id}`, { startDate: null, endDate: '2026-12-01' })).status).toBe(200);
    // Un solo día vale.
    const oneDay = { startDate: '2026-12-01', endDate: '2026-12-01' };
    expect((await client.patch(`${path}/${ana.id}`, oneDay)).status).toBe(200);
    expect((await list()).data[0]).toMatchObject(oneDay);
    const stranger = world.child('Leo', 'B');
    expect((await client.patch(`${path}/${stranger.id}`, { endDate: null })).status).toBe(404);
  });

  it('[R-02] [RN-32] taking a passenger out removes the stop that stays empty', async () => {
    const world = await routeWorld();
    const { client, memory } = world;
    const route = await world.draft();
    const [tomas, ana, bruno] = [world.child('Tomás', 'A'), world.child('Ana', 'C'), world.child('Bruno', 'A')];
    const { body } = await world.assign(route.id, [tomas.id, ana.id, bruno.id]);
    const path = `/routes/${route.id}/passengers`;
    const [stopA, stopC] = body.stops;
    const first = (await client.delete(`${path}/${tomas.id}`)).body;
    expect(stopsOf(first)).toEqual(['Casa A 07:00 Bruno', 'Casa C 07:05 Ana']);
    expect(logsOf(world, 'route_assignment').at(-1)).toMatchObject({
      action: 'DEACTIVATE',
      passengerId: tomas.id,
      before: { routeId: route.id, startDate: null, endDate: null, active: true },
      after: { routeId: route.id, active: false },
    });
    // La que se usó en un viaje no se borra: queda desactivada para el historial.
    memory.stops.find((one) => one.id === BigInt(stopA.id))!.used = true;
    const left = (await client.delete(`${path}/${bruno.id}`)).body;
    expect(stopsOf(left)).toEqual(['Casa C 07:00 Ana']);
    expect(new Map(memory.stops.map((one) => [`${one.id}`, one.active]))).toEqual(
      new Map([
        [stopA.id, false],
        [stopC.id, true],
      ]),
    );
    expect((await client.delete(`${path}/${bruno.id}`)).status).toBe(404);
  });

  it('[E-15] the card of a passenger shows its routes and place, and the list filters by route', async () => {
    const world = await routeWorld();
    const route = await world.draft();
    const [tomas, ana] = [world.child('Tomás', 'A'), world.child('Ana', 'C')];
    world.child('Leo', 'B');
    await world.assign(route.id, [tomas.id]);
    // Bruno sube en la misma parada que Ana.
    const bruno = world.child('Bruno', 'C');
    const { body } = await world.assign(route.id, [bruno.id, ana.id], { endDate: '2026-12-31' });
    expect((await world.client.get(`/passengers/${ana.id}`)).body.routes).toEqual([
      {
        id: route.id,
        name: 'Recorrido nuevo',
        direction: 'OUTBOUND',
        startDate: null,
        endDate: '2026-12-31',
        stops: [{ id: body.stops[1].id, name: 'Casa C', position: 2 }],
      },
    ]);
    const list = await world.client.get(`/passengers?routeId=${route.id}`);
    expect(names(list.body.data).sort()).toEqual(['Ana', 'Bruno', 'Tomás']);
  });
});
