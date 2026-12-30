import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRepositories, type Repositories } from '../../src/repositories';
import type { NewTrip } from '../../src/repositories/trip.repository';
import { createServices } from '../../src/services';
import { memoryLogger, testClock, testConfig, unlimited } from '../helpers/app';
import { newUser, PASSWORD } from '../helpers/auth';
import { freshMigratedDatabase } from './helpers/database';

/** Viajes contra MySQL real: el repository y el inicio por la API (V-02, V-03, RN-40, RN-41). */
describe('trips against MySQL', () => {
  let client: PrismaClient;
  let repositories: Repositories;
  let api: () => request.Agent;
  let n = 900;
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
      push: null,
      logger,
      clock: testClock(now),
    });
    const app = createApp({ config, logger, services, rateLimiters: unlimited() });
    api = () => request.agent(app);
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  /** Una empresa con su administrador, que además maneja, y un recorrido activo de ida con Ana y Leo. */
  async function company() {
    const number = n++;
    const account = newUser(number);
    const registered = await api().post('/api/v1/auth/register').send(account);
    const userId = BigInt(registered.body.me.id);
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
      await client.companyMember.create({ data: { companyId: id, userId, role } });
    }
    const vehicle = await client.vehicle.create({ data: { companyId: id, licensePlate: `SBA ${number}`, seats: 2 } });
    const school = await client.destination.create({ data: { companyId: id, name: 'Escuela', ...place(-56.1) } });
    const child = async (firstName: string, lng: number) => {
      const family = await client.family.create({ data: { companyId: id, name: firstName } });
      await client.address.create({
        data: {
          familyId: family.id,
          shortName: `Casa ${firstName}`,
          status: 'ACCEPTED',
          createdBy: userId,
          ...place(lng),
        },
      });
      return client.passenger.create({
        data: {
          companyId: id,
          familyId: family.id,
          firstName,
          lastName: 'Pérez',
          destinationId: school.id,
          status: 'READY',
        },
      });
    };
    const { body } = await api().post('/api/v1/auth/login').send({ email: account.email, password: PASSWORD });
    const headers = { Authorization: `Bearer ${body.tokens.accessToken}` };
    const http = {
      get: (path: string) => api().get(`/api/v1${path}`).set(headers),
      post: (path: string, data?: object) => api().post(`/api/v1${path}`).set(headers).send(data),
      put: (path: string, data?: object) => api().put(`/api/v1${path}`).set(headers).send(data),
      patch: (path: string, data?: object) => api().patch(`/api/v1${path}`).set(headers).send(data),
    };
    const kids = [await child('Ana', -56.2), await child('Leo', -56.17)];
    const route = (await http.post('/routes', { roundTrip: false, name: 'Ida' })).body;
    await http.put(`/routes/${route.id}/destinations`, { destinations: [{ destinationId: school.id.toString() }] });
    await http.patch(`/routes/${route.id}`, {
      vehicleId: vehicle.id.toString(),
      driverId: userId.toString(),
      weekdays: [3],
    });
    await http.post(`/routes/${route.id}/passengers`, { passengerIds: kids.map((one) => one.id.toString()) });
    const confirmed = await http.post(`/routes/${route.id}/confirm`);
    if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
    return { id, scope: { companyId: id }, userId, vehicle, school, kids, routeId: route.id as string, http };
  }

  it('[V-02] [RN-41] starts the trip with the stops and passengers of the day; an absent one is «No viaja»', async () => {
    const sur = await company();
    await client.absence.create({
      data: {
        passengerId: sur.kids[1]!.id,
        startDate: new Date('2026-12-16T00:00:00Z'),
        endDate: new Date('2026-12-16T00:00:00Z'),
        direction: 'BOTH',
        source: 'COMPANY',
        createdBy: sur.userId,
      },
    });
    expect((await sur.http.get('/trips/today')).body).toEqual({
      date: '2026-12-16',
      data: [
        {
          route: { id: sur.routeId, name: 'Ida', direction: 'OUTBOUND', departureTime: '07:00' },
          passengers: 1,
          notRiding: 1,
          tripId: null,
        },
      ],
    });
    const started = await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() });
    expect(started.status).toBe(201);
    const stop = (id: string) => started.body.stops.find((one: { id: string }) => one.id === id).name;
    expect(
      started.body.stops.map((one: { name: string; estimatedTime: string }) => `${one.name} ${one.estimatedTime}`),
    ).toEqual(['Casa Ana 07:00', 'Casa Leo 07:05', 'Escuela 07:10']);
    expect(
      started.body.passengers.map(
        (one: { passenger: { firstName: string }; homeStopId: string; destinationStopId: string; status: string }) =>
          `${one.passenger.firstName} ${stop(one.homeStopId)} → ${stop(one.destinationStopId)} ${one.status}`,
      ),
    ).toEqual(['Ana Casa Ana → Escuela PENDING', 'Leo Casa Leo → Escuela NOT_RIDING']);
    expect((await sur.http.get(`/trips/${started.body.id}`)).body).toEqual(started.body);
    expect((await sur.http.get('/trips/today')).body.data[0].tripId).toBe(started.body.id);
  });

  it('[V-03] two taps at the same time: the database keeps one trip in progress per route', async () => {
    const sur = await company();
    const start = (clientId: string) => sur.http.post('/trips', { routeId: sur.routeId, clientId });
    const results = await Promise.all([start(crypto.randomUUID()), start(crypto.randomUUID())]);
    expect(results.map((one) => one.status).sort()).toEqual([201, 409]);
    const clientId = crypto.randomUUID();
    const other = await company();
    const same = await Promise.all([
      other.http.post('/trips', { routeId: other.routeId, clientId }),
      other.http.post('/trips', { routeId: other.routeId, clientId }),
    ]);
    expect(same.map((one) => one.status).sort()).toEqual([200, 201]);
    expect(same[0]!.body.id).toBe(same[1]!.body.id);
    expect(await client.trip.count({ where: { companyId: { in: [sur.id, other.id] } } })).toBe(2);
    // Lo que se escribió del que perdió no queda: ni paradas ni pasajeros sueltos.
    expect(await client.tripStop.count({ where: { trip: { companyId: { in: [sur.id, other.id] } } } })).toBe(6);
    expect(await client.tripPassenger.count({ where: { trip: { companyId: { in: [sur.id, other.id] } } } })).toBe(4);
  });

  it('[V-03] [RN-08] the repository: TAKEN for a repeated phone id or a second trip in progress, and each company sees its own', async () => {
    const sur = await company();
    const norte = await company();
    const { trips } = repositories;
    const trip = (clientId: string, routeId = BigInt(sur.routeId)): NewTrip => ({
      routeId,
      date: '2026-12-16',
      direction: 'OUTBOUND',
      driverId: sur.userId,
      vehicleId: sur.vehicle.id,
      clientId,
      startedAt: now,
      stops: [
        {
          type: 'ADDRESS',
          stopId: null,
          destinationId: null,
          name: 'Esquina',
          addressLine: 'Calle 1',
          lat: -34.9,
          lng: -56.2,
          estimatedTime: '07:00',
        },
        {
          type: 'DESTINATION',
          stopId: null,
          destinationId: sur.school.id,
          name: 'Escuela',
          addressLine: 'Calle 2',
          lat: -34.9,
          lng: -56.1,
          estimatedTime: null,
        },
      ],
      passengers: [{ passengerId: sur.kids[0]!.id, homeStop: 0, destinationStop: 1, status: 'PENDING' }],
    });
    const clientId = crypto.randomUUID();
    const id = await repositories.transactions.run((tx) => trips.create(sur.scope, trip(clientId), tx));
    expect(typeof id).toBe('bigint');
    const saved = await trips.findById(sur.scope, id as bigint);
    expect(saved).toEqual({
      id,
      route: { id: BigInt(sur.routeId), name: 'Ida' },
      date: '2026-12-16',
      direction: 'OUTBOUND',
      status: 'IN_PROGRESS',
      clientId,
      startedAt: now,
      finishedAt: null,
      cancellationReason: null,
      driver: { id: sur.userId, firstName: 'Ana', lastName: 'Pérez' },
      vehicle: { id: sur.vehicle.id, licensePlate: sur.vehicle.licensePlate, seats: 2 },
      stops: [
        {
          id: saved!.stops[0]!.id,
          type: 'ADDRESS',
          stopId: null,
          destinationId: null,
          name: 'Esquina',
          addressLine: 'Calle 1',
          lat: -34.9,
          lng: -56.2,
          estimatedTime: '07:00',
          arrivedAt: null,
          departedAt: null,
        },
        {
          id: saved!.stops[1]!.id,
          type: 'DESTINATION',
          stopId: null,
          destinationId: sur.school.id,
          name: 'Escuela',
          addressLine: 'Calle 2',
          lat: -34.9,
          lng: -56.1,
          estimatedTime: null,
          arrivedAt: null,
          departedAt: null,
        },
      ],
      passengers: [
        {
          id: saved!.passengers[0]!.id,
          passenger: { id: sur.kids[0]!.id, firstName: 'Ana', lastName: 'Pérez' },
          homeStopId: saved!.stops[0]!.id,
          destinationStopId: saved!.stops[1]!.id,
          status: 'PENDING',
        },
      ],
    });
    expect(await trips.findByClientId(sur.scope, clientId)).toEqual(saved);
    expect(await trips.inProgress(sur.scope, [BigInt(sur.routeId), 999_999n])).toEqual(
      new Map([[BigInt(sur.routeId), id]]),
    );
    // Otra empresa no lo ve.
    expect(await trips.findById(norte.scope, id as bigint)).toBeNull();
    expect(await trips.findByClientId(norte.scope, clientId)).toBeNull();
    expect(await trips.inProgress(norte.scope, [BigInt(sur.routeId)])).toEqual(new Map());
    // Otro en curso del mismo recorrido, o el mismo clientId: TAKEN, y no queda nada a medias.
    const run = (data: NewTrip) => repositories.transactions.run((tx) => trips.create(sur.scope, data, tx));
    expect(await run(trip(crypto.randomUUID()))).toBe('TAKEN');
    await client.trip.update({ where: { id: id as bigint }, data: { status: 'FINISHED', inProgressRouteId: null } });
    expect(await run(trip(clientId))).toBe('TAKEN');
    expect(await client.trip.count({ where: { companyId: sur.id } })).toBe(1);
    expect(await client.tripStop.count({ where: { trip: { companyId: sur.id } } })).toBe(2);
    // Otro error de la base no se confunde con TAKEN: sale como error, y no queda nada a medias.
    const broken = {
      ...trip(crypto.randomUUID()),
      passengers: [{ passengerId: 999_999n, homeStop: 0, destinationStop: 1, status: 'PENDING' as const }],
    };
    await expect(run(broken)).rejects.toThrow();
    expect(await client.trip.count({ where: { companyId: sur.id } })).toBe(1);
    // Terminado el anterior, se puede iniciar otro.
    expect(typeof (await run(trip(crypto.randomUUID())))).toBe('bigint');
    expect(await trips.inProgress(sur.scope, [BigInt(sur.routeId)])).toEqual(
      new Map([[BigInt(sur.routeId), expect.any(BigInt)]]),
    );
  });

  it('[V-05] [V-07] [V-08] [V-09] [V-10] marks, «Llegué a», finish and cancel against MySQL', async () => {
    const sur = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const [ana, leo] = trip.passengers.map((one: { id: string }) => one.id);
    const school = trip.stops.find((one: { type: string }) => one.type === 'DESTINATION').id;
    const at = (minute: number) => `2026-12-16T12:0${minute}:00.000Z`;
    const first = { tripPassengerId: ana, status: 'NO_SHOW', clientId: crypto.randomUUID(), capturedAt: at(1) };
    const marked = await sur.http.post(`/trips/${trip.id}/marks`, {
      marks: [
        first,
        first,
        { tripPassengerId: leo, status: 'BOARDED', clientId: crypto.randomUUID(), capturedAt: at(2) },
      ],
    });
    expect(marked.body.rejected).toEqual([]);
    const [saved] = await repositories.trips.marks(sur.scope, BigInt(trip.id));
    expect(saved).toEqual({
      id: saved!.id,
      tripPassengerId: BigInt(ana),
      status: 'NO_SHOW',
      clientId: first.clientId,
      capturedAt: new Date(at(1)),
      correctsMarkId: null,
    });
    // Corrige a Ana: la marca nueva dice cuál corrige (V-06).
    await sur.http.post(`/trips/${trip.id}/marks`, {
      marks: [
        {
          tripPassengerId: ana,
          status: 'BOARDED',
          clientId: crypto.randomUUID(),
          capturedAt: at(3),
          correctsMarkId: saved!.id.toString(),
        },
      ],
    });
    const all = await repositories.trips.marks(sur.scope, BigInt(trip.id));
    expect(all.map((one) => [one.status, one.correctsMarkId])).toEqual([
      ['NO_SHOW', null],
      ['BOARDED', null],
      ['BOARDED', saved!.id],
    ]);
    const norte = await company();
    expect(await repositories.trips.marks(norte.scope, BigInt(trip.id))).toEqual([]);
    const arrived = await sur.http.post(`/trips/${trip.id}/stops/${school}/arrive`, { capturedAt: at(9) });
    expect(arrived.body.passengers.map((one: { status: string }) => one.status)).toEqual([
      'DROPPED_OFF',
      'DROPPED_OFF',
    ]);
    expect(arrived.body.stops.find((one: { id: string }) => one.id === school).arrivedAt).toBe(at(9));
    expect((await sur.http.get(`/trips/${trip.id}/pending`)).body).toEqual({ passengers: [], destinations: [] });
    const finished = await sur.http.post(`/trips/${trip.id}/finish`);
    expect(finished.body).toMatchObject({ status: 'FINISHED', finishedAt: now.toISOString() });
    expect((await client.trip.findUniqueOrThrow({ where: { id: BigInt(trip.id) } })).inProgressRouteId).toBeNull();
    // Libre el recorrido, se puede iniciar otro, y cancelarlo con motivo.
    const second = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const canceled = await sur.http.post(`/trips/${second.id}/cancel`, { reason: 'Lluvia' });
    expect(canceled.body).toMatchObject({ status: 'CANCELED', cancellationReason: 'Lluvia' });
    expect(
      (await sur.http.post(`/trips/${second.id}/marks`, { marks: [{ ...first, clientId: crypto.randomUUID() }] }))
        .status,
    ).toBe(409);
  });

  it('[V-18] «Salí de» on the way back, against MySQL; another company cannot touch the stop', async () => {
    const sur = await company();
    const { id: tripId } = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() }))
      .body;
    // Lo pasa a vuelta en la base, para probar «Salí de» sin armar otro recorrido.
    await client.trip.update({ where: { id: BigInt(tripId) }, data: { direction: 'RETURN' } });
    const trip = (await sur.http.get(`/trips/${tripId}`)).body;
    const school = trip.stops.find((one: { type: string }) => one.type === 'DESTINATION').id;
    const norte = await company();
    await repositories.transactions.run((tx) =>
      repositories.trips.updateStop(norte.scope, BigInt(tripId), BigInt(school), { departedAt: now }, [], tx),
    );
    await repositories.transactions.run((tx) =>
      repositories.trips.close(
        norte.scope,
        BigInt(tripId),
        { status: 'CANCELED', finishedAt: now, cancellationReason: null },
        tx,
      ),
    );
    expect((await sur.http.get(`/trips/${tripId}`)).body).toEqual(trip);
    const refused = await sur.http.post(`/trips/${tripId}/stops/${school}/depart`);
    expect(refused.body.error.code).toBe('PASSENGERS_UNMARKED');
    await sur.http.post(`/trips/${tripId}/marks`, {
      marks: trip.passengers.map((one: { id: string }) => ({
        tripPassengerId: one.id,
        status: 'BOARDED',
        clientId: crypto.randomUUID(),
        capturedAt: now.toISOString(),
      })),
    });
    const left = await sur.http.post(`/trips/${tripId}/stops/${school}/depart`);
    expect(left.body.stops.find((one: { id: string }) => one.id === school).departedAt).toBe(now.toISOString());
  });

  it('[V-12] [V-13] [H-01] GPS points against MySQL: a repeated one is saved once, the path comes in order, and only for its company', async () => {
    const sur = await company();
    const other = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const at = (second: number) => `2026-12-16T12:00:${String(second).padStart(2, '0')}.250Z`;
    const points = [
      { lat: -34.92, lng: -56.16, accuracyM: 8, speed: 32.5, heading: 270, capturedAt: at(10) },
      { lat: -34.9, lng: -56.16, capturedAt: at(0) },
    ];
    expect((await sur.http.post(`/trips/${trip.id}/locations`, { points })).body).toEqual({ saved: 2 });
    // Lo mismo otra vez, desde la cola: no se guarda dos veces (índice único de trip_id y captured_at).
    const again = { points: [...points, { lat: -34.91, lng: -56.16, capturedAt: at(5) }] };
    expect((await sur.http.post(`/trips/${trip.id}/locations`, again)).body).toEqual({ saved: 1 });

    expect(await repositories.locations.path(sur.scope, BigInt(trip.id))).toEqual([
      { lat: -34.9, lng: -56.16, accuracyM: null, speed: null, heading: null, capturedAt: new Date(at(0)) },
      { lat: -34.91, lng: -56.16, accuracyM: null, speed: null, heading: null, capturedAt: new Date(at(5)) },
      { lat: -34.92, lng: -56.16, accuracyM: 8, speed: 32.5, heading: 270, capturedAt: new Date(at(10)) },
    ]);
    const stored = await client.location.findFirstOrThrow({
      where: { tripId: BigInt(trip.id), capturedAt: new Date(at(0)) },
    });
    expect(stored.receivedAt).toEqual(now);
    expect((await sur.http.get(`/trips/${trip.id}/locations`)).body).toMatchObject({
      distanceKm: 2.2,
      durationMinutes: 0,
    });

    // Otra empresa: ni el repository ni la API le dan el camino (RN-08).
    expect(await repositories.locations.path(other.scope, BigInt(trip.id))).toEqual([]);
    expect((await other.http.get(`/trips/${trip.id}/locations`)).status).toBe(404);
    expect((await other.http.post(`/trips/${trip.id}/locations`, { points })).status).toBe(404);
  });

  it('[V-16] [H-07] the history against MySQL: filters, newest first, counts by status, and only its company', async () => {
    const sur = await company();
    const other = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const [ana] = trip.passengers.map((one: { id: string }) => one.id);
    await sur.http.post(`/trips/${trip.id}/marks`, {
      marks: [
        { tripPassengerId: ana, status: 'BOARDED', clientId: crypto.randomUUID(), capturedAt: now.toISOString() },
      ],
    });
    await sur.http.post(`/trips/${trip.id}/finish`);
    // Uno de días antes, copiado del de hoy con otra fecha, y del mismo recorrido.
    const stored = await client.trip.findUniqueOrThrow({ where: { id: BigInt(trip.id) } });
    const older = await client.trip.create({
      data: {
        companyId: stored.companyId,
        routeId: stored.routeId,
        date: new Date('2026-12-09T00:00:00Z'),
        direction: stored.direction,
        status: 'CANCELED',
        driverId: stored.driverId,
        vehicleId: stored.vehicleId,
        clientId: crypto.randomUUID(),
        startedAt: new Date('2026-12-09T12:00:00Z'),
        finishedAt: new Date('2026-12-09T12:05:00Z'),
      },
    });
    const all = await repositories.trips.list(sur.scope, { page: 1, pageSize: 50 });
    expect(all.total).toBe(2);
    expect(all.rows.map((row) => row.id)).toEqual([BigInt(trip.id), older.id]);
    expect(all.rows[0]).toEqual({
      id: BigInt(trip.id),
      route: { id: BigInt(sur.routeId), name: 'Ida' },
      date: '2026-12-16',
      direction: 'OUTBOUND',
      status: 'FINISHED',
      startedAt: now,
      finishedAt: now,
      driver: { id: sur.userId, firstName: expect.any(String), lastName: expect.any(String) },
      vehicle: { id: sur.vehicle.id, licensePlate: sur.vehicle.licensePlate },
      statuses: ['BOARDED', 'PENDING'],
    });
    const ids = async (filters: object) =>
      (await repositories.trips.list(sur.scope, { page: 1, pageSize: 50, ...filters })).rows.map((row) => row.id);
    expect(await ids({ from: '2026-12-10' })).toEqual([BigInt(trip.id)]);
    expect(await ids({ to: '2026-12-09' })).toEqual([older.id]);
    expect(await ids({ from: '2026-12-09', to: '2026-12-16' })).toHaveLength(2);
    expect(await ids({ routeId: BigInt(sur.routeId) })).toHaveLength(2);
    expect(await ids({ routeId: BigInt(other.routeId) })).toEqual([]);
    expect(await ids({ destinationId: sur.school.id })).toEqual([BigInt(trip.id)]);
    expect(await ids({ destinationId: other.school.id })).toEqual([]);
    expect(await ids({ driverId: sur.userId })).toHaveLength(2);
    expect(await ids({ driverId: other.userId })).toEqual([]);
    expect(await ids({ pageSize: 1, page: 2 })).toEqual([older.id]);

    const page = await sur.http.get('/trips?from=2026-12-16');
    expect(page.body.data[0].passengers).toEqual({ boarded: 1, noShow: 0, notRiding: 0, unmarked: 1 });
    expect(await repositories.trips.list(other.scope, { page: 1, pageSize: 50 })).toEqual({ rows: [], total: 0 });
  });

  it('[RN-45] closing stale trips against MySQL: candidates from every company with their time zone, closed once', async () => {
    const sur = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const id = BigInt(trip.id);
    expect(await repositories.trips.findInProgressBefore('2026-12-16')).not.toContainEqual(
      expect.objectContaining({ id }),
    );
    expect(await repositories.trips.findInProgressBefore('2026-12-17')).toContainEqual({
      id,
      companyId: sur.id,
      date: '2026-12-16',
      timeZone: 'America/Montevideo',
    });
    const at = new Date('2026-12-17T04:00:00.000Z');
    expect(await repositories.trips.autoClose({ companyId: sur.id + 1000n }, id, at)).toBe(false);
    expect(await repositories.trips.autoClose(sur.scope, id, at)).toBe(true);
    expect(await repositories.trips.autoClose(sur.scope, id, at)).toBe(false);
    const stored = await client.trip.findUniqueOrThrow({ where: { id } });
    expect(stored).toMatchObject({ status: 'AUTO_CLOSED', finishedAt: at, inProgressRouteId: null });
    expect(await repositories.trips.findInProgressBefore('2026-12-17')).not.toContainEqual(
      expect.objectContaining({ id }),
    );
    // El recorrido quedó libre: se puede iniciar otro viaje.
    const again = await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() });
    expect(again.status).toBe(201);
  });

  it('[E-10] the fleet against MySQL: the last point of each trip in progress, only for its company', async () => {
    const sur = await company();
    const other = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const id = BigInt(trip.id);
    expect(await repositories.locations.latest(sur.scope, [])).toEqual(new Map());
    expect(await repositories.locations.latest(sur.scope, [id])).toEqual(new Map());
    await sur.http.post(`/trips/${trip.id}/locations`, {
      points: [
        { lat: -34.9, lng: -56.16, capturedAt: '2026-12-16T12:00:10.000Z' },
        { lat: -34.91, lng: -56.15, speed: 20, heading: 45, capturedAt: '2026-12-16T12:00:20.000Z' },
      ],
    });
    expect(await repositories.locations.latest(sur.scope, [id])).toEqual(
      new Map([
        [
          id,
          {
            lat: -34.91,
            lng: -56.15,
            accuracyM: null,
            speed: 20,
            heading: 45,
            capturedAt: new Date('2026-12-16T12:00:20.000Z'),
          },
        ],
      ]),
    );
    expect(await repositories.locations.latest(other.scope, [id])).toEqual(new Map());
    const fleet = (await sur.http.get('/trips/in-progress')).body.data;
    expect(fleet.map((one: { id: string }) => one.id)).toEqual([trip.id]);
    expect(fleet[0].position).toMatchObject({ lat: -34.91, lng: -56.15 });
    expect((await other.http.get('/trips/in-progress')).body).toEqual({ data: [] });
  });

  it('[F-04] the trips of a passenger on a day, against MySQL, newest first and only for its company', async () => {
    const sur = await company();
    const other = await company();
    const trip = (await sur.http.post('/trips', { routeId: sur.routeId, clientId: crypto.randomUUID() })).body;
    const [ana] = sur.kids;
    const found = await repositories.trips.findForPassenger(sur.scope, ana!.id, '2026-12-16');
    expect(found.map((one) => one.id)).toEqual([BigInt(trip.id)]);
    expect(found[0]!.passengers.map((one) => one.passenger.firstName)).toEqual(['Ana', 'Leo']);
    expect(await repositories.trips.findForPassenger(sur.scope, ana!.id, '2026-12-15')).toEqual([]);
    expect(await repositories.trips.findForPassenger(other.scope, ana!.id, '2026-12-16')).toEqual([]);
    expect(await repositories.trips.findForPassenger(sur.scope, other.kids[0]!.id, '2026-12-16')).toEqual([]);
  });
});
