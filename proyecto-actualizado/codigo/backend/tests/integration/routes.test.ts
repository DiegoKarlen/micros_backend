import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRepositories, type Repositories } from '../../src/repositories';
import { createServices } from '../../src/services';
import { memoryLogger, testClock, testConfig, unlimited } from '../helpers/app';
import { newUser, PASSWORD } from '../helpers/auth';
import { freshMigratedDatabase } from './helpers/database';

/** Recorridos contra MySQL real: el repository, y el asistente entero por la API. */
describe('routes against MySQL', () => {
  let client: PrismaClient;
  let repositories: Repositories;
  let api: () => request.Agent;
  let n = 700;
  const now = new Date('2026-12-16T12:00:00.000Z');
  const place = (lng: number) => ({ addressLine: `Calle ${lng}`, lat: -34.9, lng });

  beforeAll(async () => {
    let url: string;
    ({ client, url } = await freshMigratedDatabase());
    repositories = createRepositories(client);
    const { logger } = memoryLogger();
    const config = testConfig({ DATABASE_URL: url });
    const services = createServices(repositories, {
      config,
      mailer: new MemoryMailer(),
      places: new MemoryPlaceFinder(),
      distances: new MemoryRouteDistances(),
      logger,
      clock: testClock(now),
    });
    const app = createApp({ config, logger, services, rateLimiters: unlimited() });
    api = () => request.agent(app);
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  /** Una empresa con su administrador, un vehículo, dos destinos y pasajeros con su domicilio. */
  async function company() {
    const number = n++;
    const account = newUser(number);
    const registered = await api().post('/api/v1/auth/register').send(account);
    const adminId = BigInt(registered.body.me.id);
    const { id } = await client.company.create({
      data: {
        name: `Empresa ${number}`,
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Contacto',
        contactPhone: '099000000',
        contactEmail: `empresa${number}@test.local`,
        billingDay: 16,
        status: 'ACTIVE',
      },
    });
    for (const role of ['ADMIN', 'DRIVER'] as const) {
      await client.companyMember.create({ data: { companyId: id, userId: adminId, role } });
    }
    const vehicle = await client.vehicle.create({ data: { companyId: id, licensePlate: `SBA ${number}`, seats: 2 } });
    const destination = (name: string, lng: number) =>
      client.destination.create({ data: { companyId: id, name, ...place(lng) } });
    const child = async (firstName: string, lng: number, data: { ridesReturn?: boolean } = {}) => {
      const family = await client.family.create({ data: { companyId: id, name: firstName } });
      const address = await client.address.create({
        data: { familyId: family.id, shortName: 'Casa', status: 'ACCEPTED', createdBy: adminId, ...place(lng) },
      });
      const passenger = await client.passenger.create({
        data: {
          companyId: id,
          familyId: family.id,
          firstName,
          lastName: 'Pérez',
          destinationId: school.id,
          status: 'READY',
          ...data,
        },
      });
      return { ...passenger, address };
    };
    const [school, club] = [await destination('Escuela', -56.1), await destination('Club', -56.08)];
    const { body } = await api().post('/api/v1/auth/login').send({ email: account.email, password: PASSWORD });
    const headers = { Authorization: `Bearer ${body.tokens.accessToken}` };
    const call =
      (method: 'get' | 'post' | 'put' | 'patch' | 'delete') =>
      async (path: string, data?: object): Promise<request.Response> => {
        const agent = api();
        return agent[method](`/api/v1${path}`).set(headers).send(data);
      };
    const http = {
      get: call('get'),
      post: call('post'),
      put: call('put'),
      patch: call('patch'),
      delete: call('delete'),
    };
    return { id, scope: { companyId: id }, adminId, vehicle, school, club, child, http };
  }

  const draft = { name: 'Ida', direction: 'OUTBOUND' as const, weekdays: [1, 7], departureTime: '07:30' };

  it('[R-06] [R-07] [R-12] saves a route with its days, time, destinations and defaults', async () => {
    const sur = await company();
    const { routes } = repositories;
    const id = await routes.create(sur.scope, draft, now);
    expect(await routes.findById(sur.scope, id)).toEqual({
      id,
      ...draft,
      status: 'DRAFT',
      wizardStep: 1,
      pairedRouteId: null,
      vehicle: null,
      driver: null,
      destinations: [],
      stops: [],
      assignments: [],
      createdAt: now,
    });
    const times = { entryTime: '08:00', departureTime: '12:15' };
    await routes.setDestinations(sur.scope, id, [
      { destinationId: sur.school.id, entryTime: null, departureTime: null },
    ]);
    await routes.setDestinations(sur.scope, id, [
      { destinationId: sur.club.id, ...times },
      { destinationId: sur.school.id, entryTime: null, departureTime: null },
    ]);
    const changes = { name: 'Otra', weekdays: [2, 3, 4, 5, 6], departureTime: '23:59', status: 'ACTIVE' as const };
    const defaults = { vehicleId: sur.vehicle.id, driverId: sur.adminId, wizardStep: null };
    await routes.update(sur.scope, id, { ...changes, ...defaults });
    const stop = { name: 'Plaza', ...place(-56.15), manual: true, sortOrder: 1 };
    const stopId = await routes.createStop(sur.scope, id, stop, now);
    await routes.setMinutes(sur.scope, id, {
      stops: new Map([[stopId, 3]]),
      destinations: new Map([[sur.school.id, 9]]),
    });
    const saved = (await routes.findById(sur.scope, id))!;
    expect(saved).toMatchObject({
      ...changes,
      wizardStep: null,
      vehicle: { id: sur.vehicle.id, licensePlate: sur.vehicle.licensePlate, seats: 2 },
      driver: { id: sur.adminId },
    });
    expect(saved.destinations).toEqual([
      { id: sur.club.id, name: 'Club', ...place(-56.08), ...times, minutesFromDeparture: 0 },
      {
        id: sur.school.id,
        name: 'Escuela',
        ...place(-56.1),
        entryTime: null,
        departureTime: null,
        minutesFromDeparture: 9,
      },
    ]);
    expect(saved.stops).toEqual([
      { id: stopId, name: 'Plaza', ...place(-56.15), manual: true, minutesFromDeparture: 3, passengers: [] },
    ]);
    await routes.update(sur.scope, id, { name: 'Solo el nombre' });
    expect(await routes.findById(sur.scope, id)).toMatchObject({ weekdays: changes.weekdays, departureTime: '23:59' });
  });

  it('[R-17] [RN-08] lists the active company only, by departure time, with filters and pages', async () => {
    const [sur, other] = [await company(), await company()];
    const { routes } = repositories;
    const late = await routes.create(sur.scope, { ...draft, departureTime: '12:00', weekdays: [1, 2] }, now);
    const early = await routes.create(sur.scope, { ...draft, departureTime: '06:00', weekdays: [7] }, now);
    await routes.create(other.scope, draft, now);
    await routes.setDestinations(sur.scope, late, [
      { destinationId: sur.club.id, entryTime: null, departureTime: null },
    ]);
    await routes.update(sur.scope, early, { driverId: sur.adminId, status: 'ACTIVE' });
    const list = async (filter: object) => {
      const { data, total } = await routes.list(sur.scope, { page: 1, pageSize: 50, ...filter });
      return [total, data.map((route) => route.id)];
    };
    expect(await list({})).toEqual([2, [early, late]]);
    expect(await list({ status: 'ACTIVE' })).toEqual([1, [early]]);
    expect(await list({ destinationId: sur.club.id })).toEqual([1, [late]]);
    expect(await list({ driverId: sur.adminId })).toEqual([1, [early]]);
    expect(await list({ weekday: 1 })).toEqual([1, [late]]);
    expect(await list({ weekday: 2 })).toEqual([1, [late]]);
    expect(await list({ weekday: 7 })).toEqual([1, [early]]);
    expect(await list({ weekday: 3 })).toEqual([0, []]);
    expect(await list({ page: 2, pageSize: 1 })).toEqual([2, [late]]);
    expect(await routes.idsOfDestination(sur.scope, sur.club.id)).toEqual([late]);
    expect(await routes.idsOfDestination(other.scope, sur.club.id)).toEqual([]);
  });

  it('[RN-08] never reads or writes a route of another company', async () => {
    const [sur, other] = [await company(), await company()];
    const { routes } = repositories;
    const id = await routes.create(sur.scope, draft, now);
    const tomas = await sur.child('Tomás', -56.2);
    const stop = { name: 'Casa', ...place(-56.2), manual: false, sortOrder: 1 };
    const stopId = await routes.createStop(sur.scope, id, stop, now);
    const link = { passengerId: tomas.id, addressId: tomas.address.id };
    await routes.linkPassenger(sur.scope, stopId, link);
    const dates = { startDate: null, endDate: null };
    const assignmentId = await routes.assign(
      sur.scope,
      id,
      { passengerId: tomas.id, createdBy: sur.adminId, ...dates },
      now,
    );
    const before = await routes.findById(sur.scope, id);

    const { scope } = other;
    const writes = [
      () => routes.update(scope, id, { name: 'X' }),
      () => routes.delete(scope, id),
      () => routes.setDestinations(scope, id, []),
      () => routes.assign(scope, id, { passengerId: tomas.id, createdBy: other.adminId, ...dates }, now),
      () => routes.setAssignmentDates(scope, assignmentId, { startDate: '2026-12-16', endDate: null }),
      () => routes.createStop(scope, id, stop, now),
      () => routes.updateStop(scope, stopId, { name: 'X' }),
      () => routes.removeStop(scope, stopId),
      () => routes.setStopOrder(scope, id, [stopId]),
      () => routes.linkPassenger(scope, stopId, link),
      () => routes.setMinutes(scope, id, { stops: new Map([[stopId, 9]]), destinations: new Map() }),
    ];
    for (const write of writes) await expect(write()).rejects.toMatchObject({ code: 'P2025' });
    await routes.unlinkPassenger(scope, stopId, link);
    expect(await routes.unassign(scope, tomas.id, id, now)).toEqual([]);
    expect(await routes.findById(scope, id)).toBeNull();
    expect(await routes.idsOfPassengers(scope, [tomas.id])).toEqual([]);
    expect(await routes.travelers(scope, [tomas.id])).toEqual([]);
    expect(await routes.isUsed(scope, id)).toBe(false);
    expect(await routes.findById(sur.scope, id)).toEqual(before);
  });

  it('[R-08] [R-16] [RN-32] keeps assignments and stops, and a used stop is only deactivated', async () => {
    const sur = await company();
    const { routes, passengers } = repositories;
    const id = await routes.create(sur.scope, draft, now);
    const second = await routes.create(sur.scope, draft, now);
    const [tomas, ana] = [await sur.child('Tomás', -56.2), await sur.child('Ana', -56.14)];
    const dates = { startDate: '2026-12-16', endDate: '2026-12-31' };
    const add = (routeId: bigint, passengerId: bigint, range: { startDate: string | null; endDate: string | null }) =>
      routes.assign(sur.scope, routeId, { passengerId, createdBy: sur.adminId, ...range }, now);
    const first = await add(id, tomas.id, dates);
    await add(id, ana.id, { startDate: null, endDate: null });
    await add(second, tomas.id, { startDate: null, endDate: null });
    const person = { id: tomas.id, firstName: 'Tomás', lastName: 'Pérez' };
    expect((await routes.findById(sur.scope, id))!.assignments[0]).toEqual({ id: first, passenger: person, ...dates });
    await routes.setAssignmentDates(sur.scope, first, { startDate: null, endDate: '2027-01-31' });
    expect((await routes.findById(sur.scope, id))!.assignments[0]).toMatchObject({
      startDate: null,
      endDate: '2027-01-31',
    });
    expect(await routes.idsOfPassengers(sur.scope, [tomas.id, ana.id])).toEqual([id, second]);
    expect(await routes.idsOfPassengers(sur.scope, [ana.id])).toEqual([id]);

    const stop = (name: string) => ({ name, ...place(-56.15), manual: true, sortOrder: 1 });
    const [a, b] = [
      await routes.createStop(sur.scope, id, stop('A'), now),
      await routes.createStop(sur.scope, id, stop('B'), now),
    ];
    const link = { passengerId: tomas.id, addressId: tomas.address.id };
    await routes.linkPassenger(sur.scope, b, link);
    await routes.setStopOrder(sur.scope, id, [b, a]);
    await routes.updateStop(sur.scope, a, { name: 'A2', ...place(-56.16), minutesFromDeparture: 4 });
    const stops = (await routes.findById(sur.scope, id))!.stops;
    expect(stops.map((one) => [one.id, one.name, one.lng, one.minutesFromDeparture])).toEqual([
      [b, 'B', -56.15, 0],
      [a, 'A2', -56.16, 4],
    ]);
    expect(stops[0]!.passengers).toEqual([{ ...person, addressId: tomas.address.id }]);

    // Un viaje que pasó por A: queda desactivada. B se borra.
    const trip = await client.trip.create({
      data: {
        companyId: sur.id,
        routeId: id,
        date: now,
        direction: 'OUTBOUND',
        driverId: sur.adminId,
        vehicleId: sur.vehicle.id,
        clientId: `00000000-0000-4000-8000-000000000${n}`,
        startedAt: now,
      },
    });
    await client.tripStop.create({
      data: { tripId: trip.id, sortOrder: 1, type: 'ADDRESS', stopId: a, name: 'A', lat: '-34.9', lng: '-56.15' },
    });
    await routes.unlinkPassenger(sur.scope, b, link);
    for (const one of [a, b]) await routes.removeStop(sur.scope, one);
    expect((await routes.findById(sur.scope, id))!.stops).toEqual([]);
    const left = await client.stop.findMany({ where: { routeId: id }, select: { id: true, active: true } });
    expect(left).toEqual([{ id: a, active: false }]);
    expect(await routes.isUsed(sur.scope, id)).toBe(true);
    expect(await routes.isUsed(sur.scope, second)).toBe(false);

    const list = (routeId: bigint) => passengers.list(sur.scope, { routeId, page: 1, pageSize: 50 });
    expect((await list(id)).data.map((one) => one.firstName)).toEqual(['Ana', 'Tomás']);
    expect(await routes.unassign(sur.scope, ana.id, second, now)).toEqual([]);
    expect(await routes.unassign(sur.scope, tomas.id, id, now)).toEqual([id]);
    expect((await list(id)).data.map((one) => one.firstName)).toEqual(['Ana']);
    expect(await routes.idsOfPassengers(sur.scope, [tomas.id])).toEqual([second]);
  });

  it('[RN-32] a message counts as used, and a deleted route takes everything of its own', async () => {
    const sur = await company();
    const { routes } = repositories;
    const [id, pair] = [await routes.create(sur.scope, draft, now), await routes.create(sur.scope, draft, now)];
    await routes.update(sur.scope, id, { pairedRouteId: pair });
    await routes.update(sur.scope, pair, { pairedRouteId: id });
    const tomas = await sur.child('Tomás', -56.2);
    const dates = { startDate: null, endDate: null };
    for (const one of [id, pair]) {
      await routes.setDestinations(sur.scope, one, [
        { destinationId: sur.school.id, entryTime: null, departureTime: null },
      ]);
      await routes.assign(sur.scope, one, { passengerId: tomas.id, createdBy: sur.adminId, ...dates }, now);
      const stop = { name: 'Casa', ...place(-56.2), manual: false, sortOrder: 1 };
      const stopId = await routes.createStop(sur.scope, one, stop, now);
      await routes.linkPassenger(sur.scope, stopId, { passengerId: tomas.id, addressId: tomas.address.id });
    }
    const other = (await routes.findById(sur.scope, pair))!;
    await routes.delete(sur.scope, id);
    expect(await routes.findById(sur.scope, id)).toBeNull();
    expect(await client.stop.count({ where: { routeId: id } })).toBe(0);
    expect(await client.routeAssignment.count({ where: { routeId: id } })).toBe(0);
    expect(await client.routeDestination.count({ where: { routeId: id } })).toBe(0);
    expect(await routes.findById(sur.scope, pair)).toEqual({ ...other, pairedRouteId: null });

    expect(await routes.isUsed(sur.scope, pair)).toBe(false);
    await client.message.create({
      data: { companyId: sur.id, authorId: sur.adminId, scope: 'ROUTE', routeId: pair, text: 'Hola' },
    });
    expect(await routes.isUsed(sur.scope, pair)).toBe(true);
  });

  it('[R-09] [RN-27] [RN-41] reads who can ride, their plan, and what changes on a date', async () => {
    const sur = await company();
    const { routes } = repositories;
    const [tomas, ana] = [await sur.child('Tomás', -56.2), await sur.child('Ana', -56.14, { ridesReturn: false })];
    const waiting = await sur.child('Leo', -56.15);
    await client.passenger.update({ where: { id: waiting.id }, data: { status: 'WAITING_FOR_FAMILY' } });
    const address = (status: 'ACCEPTED' | 'PENDING', active = true) =>
      client.address.create({
        data: { familyId: tomas.familyId, shortName: 'Otra', status, active, createdBy: sur.adminId, ...place(-56.13) },
      });
    const granny = await address('ACCEPTED');
    await address('PENDING');
    await address('ACCEPTED', false);
    const plan = { weekday: 3, direction: 'OUTBOUND' as const, addressId: granny.id, destinationId: sur.club.id };
    await client.weeklyPlan.create({ data: { passengerId: tomas.id, ...plan } });
    expect(await routes.travelers(sur.scope, [tomas.id, ana.id, waiting.id])).toEqual([
      {
        id: ana.id,
        firstName: 'Ana',
        lastName: 'Pérez',
        ridesOutbound: true,
        ridesReturn: false,
        destinationId: sur.school.id,
        addresses: [{ id: ana.address.id, shortName: 'Casa', ...place(-56.14) }],
        plan: [],
      },
      {
        id: tomas.id,
        firstName: 'Tomás',
        lastName: 'Pérez',
        ridesOutbound: true,
        ridesReturn: true,
        destinationId: sur.school.id,
        addresses: [
          { id: tomas.address.id, shortName: 'Casa', ...place(-56.2) },
          { id: granny.id, shortName: 'Otra', ...place(-56.13) },
        ],
        plan: [plan],
      },
    ]);

    const day = (date: string) => new Date(`${date}T00:00:00Z`);
    const change = { passengerId: tomas.id, date: day('2026-12-16'), createdBy: sur.adminId };
    const changes = [
      { ...change, direction: 'OUTBOUND' as const, addressId: tomas.address.id },
      { ...change, direction: 'OUTBOUND' as const, addressId: granny.id },
      { ...change, direction: 'OUTBOUND' as const, addressId: tomas.address.id, canceledAt: now },
      { ...change, direction: 'RETURN' as const, addressId: tomas.address.id },
      { ...change, direction: 'OUTBOUND' as const, addressId: tomas.address.id, date: day('2026-12-17') },
    ];
    for (const data of changes) await client.addressByDate.create({ data });
    const absence = { createdBy: sur.adminId, source: 'FAMILY' as const, startDate: day('2026-12-16') };
    await client.absence.create({
      data: { ...absence, passengerId: ana.id, endDate: day('2026-12-18'), direction: 'BOTH' },
    });
    await client.absence.create({
      data: { ...absence, passengerId: tomas.id, endDate: day('2026-12-16'), direction: 'RETURN' },
    });
    await client.absence.create({
      data: { ...absence, passengerId: tomas.id, endDate: day('2026-12-16'), direction: 'OUTBOUND', canceledAt: now },
    });
    const ids = [tomas.id, ana.id];
    const on = (direction: 'OUTBOUND' | 'RETURN', date: string) => routes.exceptionsOn(sur.scope, ids, direction, date);
    expect(await on('OUTBOUND', '2026-12-16')).toEqual({
      addresses: new Map([[tomas.id, granny.id]]),
      absent: new Set([ana.id]),
    });
    expect(await on('RETURN', '2026-12-16')).toEqual({
      addresses: new Map([[tomas.id, tomas.address.id]]),
      absent: new Set(ids),
    });
    expect((await on('OUTBOUND', '2026-12-18')).absent).toEqual(new Set([ana.id]));
    expect((await on('OUTBOUND', '2026-12-19')).absent).toEqual(new Set());
    expect((await on('OUTBOUND', '2026-12-15')).absent).toEqual(new Set());
    const foreign = await routes.exceptionsOn({ companyId: sur.id + 1n }, ids, 'OUTBOUND', '2026-12-16');
    expect(foreign).toEqual({ addresses: new Map(), absent: new Set() });
  });

  it('[R-04] [R-05] [R-01] [E-14] the whole wizard, and the stop that follows an accepted address', async () => {
    const { http, vehicle, adminId, school, club, child } = await company();
    const created = (await http.post('/routes', { name: 'Escuela' })).body;
    const path = `/routes/${created.id}`;
    await http.put(`${path}/destinations`, {
      destinations: [{ destinationId: `${school.id}` }, { destinationId: `${club.id}` }],
    });
    await http.patch(path, { vehicleId: `${vehicle.id}`, driverId: `${adminId}` });
    const [ana, tomas] = [await child('Ana', -56.14), await child('Tomás', -56.2)];
    const assigned = await http.post(`${path}/passengers`, { passengerIds: [`${ana.id}`, `${tomas.id}`] });
    const seen = (route: { stops: { estimatedTime: string; passengers: { firstName: string }[] }[] }) =>
      route.stops.map((stop) => `${stop.estimatedTime} ${stop.passengers.map((one) => one.firstName).join('+')}`);
    expect(seen(assigned.body)).toEqual(['07:00 Tomás', '07:05 Ana']);
    expect((await http.post(`${path}/confirm`)).body.status).toBe('ACTIVE');
    const back = (await http.get(`/routes/${created.pairedRouteId}`)).body;
    expect(back).toMatchObject({ status: 'ACTIVE', occupancy: { peak: 2, seats: 2, overCapacity: false } });
    expect(seen(back)).toEqual(['12:10 Ana', '12:15 Tomás']);

    const location = { addressLine: 'Nueva', lat: -34.9, lng: -56.12 };
    expect((await http.patch(`/addresses/${tomas.address.id}`, { location })).status).toBe(200);
    expect(seen((await http.get(path)).body)).toEqual(['07:00 Ana', '07:05 Tomás']);
    expect(seen((await http.get(`/routes/${created.pairedRouteId}`)).body)).toEqual(['12:10 Tomás', '12:15 Ana']);
    const day = (await http.get(`${path}/day?date=2026-12-16`)).body;
    expect(day.points.map((point: { onBoard: number }) => point.onBoard)).toEqual([1, 2, 0]);
    expect((await http.delete(`/passengers/${tomas.id}`)).status).toBe(204);
    expect(seen((await http.get(path)).body)).toEqual(['07:00 Ana']);
  });

  it('[RN-31] two changes at once never leave two stops for the same address', async () => {
    const { http, school, child } = await company();
    const { id } = (await http.post('/routes', { roundTrip: false })).body;
    await http.put(`/routes/${id}/destinations`, { destinations: [{ destinationId: `${school.id}` }] });
    const kids = [
      await child('Ana', -56.2),
      await child('Eva', -56.2),
      await child('Leo', -56.2),
      await child('Teo', -56.2),
    ];
    const responses = await Promise.all(
      kids.map((kid) => http.post(`/routes/${id}/passengers`, { passengerIds: [`${kid.id}`] })),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
    const { stops } = (await http.get(`/routes/${id}`)).body;
    expect(stops).toHaveLength(1);
    expect(stops[0].passengers).toHaveLength(4);

    // Mover dos domicilios a la vez a la misma casa, desde otro módulo, también.
    const location = { addressLine: 'Nueva', lat: -34.9, lng: -56.15 };
    await Promise.all(kids.slice(0, 2).map((kid) => http.patch(`/addresses/${kid.address.id}`, { location })));
    const after = (await http.get(`/routes/${id}`)).body.stops;
    expect(after.map((stop: { passengers: object[] }) => stop.passengers.length)).toEqual([2, 2]);
  });
});
