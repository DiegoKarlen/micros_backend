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
    // Terminado el anterior, se puede iniciar otro.
    expect(typeof (await run(trip(crypto.randomUUID())))).toBe('bigint');
    expect(await trips.inProgress(sur.scope, [BigInt(sur.routeId)])).toEqual(
      new Map([[BigInt(sur.routeId), expect.any(BigInt)]]),
    );
  });
});
