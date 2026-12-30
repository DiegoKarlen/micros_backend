import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRepositories } from '../../src/repositories';
import { createServices } from '../../src/services';
import { REUSE_GRACE_MS } from '../../src/services/session.service';
import { memoryLogger, testClock, testConfig, unlimited } from '../helpers/app';
import { newUser, PASSWORD } from '../helpers/auth';
import { freshMigratedDatabase } from './helpers/database';

describe('authentication against MySQL', () => {
  let client: PrismaClient;
  let url: string;
  const mailer = new MemoryMailer();
  const clock = testClock(new Date());
  let api: () => request.Agent;

  beforeAll(async () => {
    ({ client, url } = await freshMigratedDatabase());
    const { logger } = memoryLogger();
    const config = testConfig({ DATABASE_URL: url });
    const services = createServices(createRepositories(client), {
      config,
      mailer,
      places: new MemoryPlaceFinder(),
      distances: new MemoryRouteDistances(),
      push: null,
      logger,
      clock,
    });
    const app = createApp({ config, logger, services, rateLimiters: unlimited() });
    api = () => request.agent(app);
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('[A-06] register → login → refresh → reuse of a rotated token → every session revoked', async () => {
    const registered = await api().post('/api/v1/auth/register').send(newUser(1));
    expect(registered.status).toBe(201);
    const userId = BigInt(registered.body.me.id);

    const login = await api().post('/api/v1/auth/login').send({ email: 'ana1@test.local', password: PASSWORD });
    expect(login.status).toBe(200);
    const { refreshToken, accessToken } = login.body.tokens;

    const stored = await client.session.findMany({ where: { userId } });
    expect(stored).toHaveLength(2);
    expect(stored.map((session) => session.tokenHash)).not.toContain(refreshToken);

    const renewed = await api().post('/api/v1/auth/refresh').send({ refreshToken });
    expect(renewed.status).toBe(200);
    expect((await api().get('/api/v1/me').set(bearer(renewed.body.accessToken))).status).toBe(200);

    clock.advance(REUSE_GRACE_MS + 1000);
    const reuse = await api().post('/api/v1/auth/refresh').send({ refreshToken });
    expect(reuse.body.error.code).toBe('TOKEN_REUSED');

    expect(await client.session.count({ where: { userId, revokedAt: null } })).toBe(0);
    expect((await api().get('/api/v1/me').set(bearer(accessToken))).status).toBe(401);
    expect((await api().get('/api/v1/me').set(bearer(registered.body.tokens.accessToken))).status).toBe(401);
  });

  it('[A-07] keeps the failed attempts in the database and blocks the email after 5', async () => {
    await api().post('/api/v1/auth/register').send(newUser(2));
    for (let i = 0; i < 5; i++) {
      await api().post('/api/v1/auth/login').send({ email: 'ana2@test.local', password: 'mal' });
    }

    expect(await client.loginAttempt.count({ where: { email: 'ana2@test.local', succeeded: false } })).toBe(5);
    const blocked = await api().post('/api/v1/auth/login').send({ email: 'ana2@test.local', password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('LOGIN_BLOCKED');
  });

  it('[A-08] recovers the password with a single-use link stored as a hash, and closes every session', async () => {
    const { body } = await api().post('/api/v1/auth/register').send(newUser(3));
    await api().post('/api/v1/auth/forgot-password').send({ email: 'ana3@test.local' });
    const token = new URL(mailer.lastTo('ana3@test.local')!.text.match(/https?:\/\/\S+/)![0]).searchParams.get(
      'token',
    )!;

    const stored = await client.passwordResetToken.findFirstOrThrow({ where: { userId: BigInt(body.me.id) } });
    expect(stored.tokenHash).not.toBe(token);
    expect(stored.expiresAt.getTime() - stored.createdAt.getTime()).toBe(60 * 60 * 1000);

    expect((await api().post('/api/v1/auth/reset-password').send({ token, password: 'nueva-clave-1' })).status).toBe(
      204,
    );
    expect((await api().post('/api/v1/auth/reset-password').send({ token, password: 'otra-clave-2' })).status).toBe(
      400,
    );
    expect((await api().get('/api/v1/me').set(bearer(body.tokens.accessToken))).status).toBe(401);
    expect(
      (await api().post('/api/v1/auth/login').send({ email: 'ana3@test.local', password: 'nueva-clave-1' })).status,
    ).toBe(200);
  });

  it('[A-10] deletes the account logically, frees the email and keeps the data', async () => {
    const { body } = await api().post('/api/v1/auth/register').send(newUser(4));
    const userId = BigInt(body.me.id);
    const company = await client.company.create({
      data: {
        name: 'Transporte A-10',
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Contacto',
        contactPhone: '099000000',
        contactEmail: 'a10@test.local',
        billingDay: 1,
      },
    });
    const other = await client.user.create({
      data: { email: 'admin-a10@test.local', firstName: 'Otro', lastName: 'Admin', phone: '099000001' },
    });
    await client.companyMember.createMany({
      data: [
        { userId, companyId: company.id, role: 'ADMIN' },
        { userId: other.id, companyId: company.id, role: 'ADMIN' },
      ],
    });

    const me = await api().get('/api/v1/me').set(bearer(body.tokens.accessToken));
    expect(me.body.companies).toEqual([
      {
        id: company.id.toString(),
        name: 'Transporte A-10',
        status: 'TRIAL',
        roles: ['ADMIN'],
        timeZone: 'America/Montevideo',
      },
    ]);

    const deleted = await api().delete('/api/v1/me').set(bearer(body.tokens.accessToken)).send({ password: PASSWORD });
    expect(deleted.status).toBe(204);

    const user = await client.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ status: 'DELETED', email: null, deletedEmail: 'ana4@test.local', passwordHash: null });
    expect(await client.companyMember.findFirst({ where: { userId } })).toMatchObject({ status: 'INACTIVE' });
    expect(await client.session.count({ where: { userId, revokedAt: null } })).toBe(0);

    const again = await api().post('/api/v1/auth/register').send(newUser(4));
    expect(again.status).toBe(201);
  });

  it.each([
    ['TRIAL', 51],
    ['ACTIVE', 52],
    ['SUSPENDED', 53],
    ['INACTIVE', 54],
  ] as const)('[A-10] [RN-07] the only administrator of a %s company cannot delete the account', async (status, n) => {
    const { body } = await api().post('/api/v1/auth/register').send(newUser(n));
    const company = await client.company.create({
      data: {
        name: `Transporte único ${status}`,
        status,
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Contacto',
        contactPhone: '099000000',
        contactEmail: `unico-${n}@test.local`,
        billingDay: 1,
      },
    });
    await client.companyMember.create({ data: { userId: BigInt(body.me.id), companyId: company.id, role: 'ADMIN' } });

    const response = await api().delete('/api/v1/me').set(bearer(body.tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('ONLY_ADMIN');
    expect(await client.user.findUniqueOrThrow({ where: { id: BigInt(body.me.id) } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('[A-10] a driver with a trip in progress cannot delete the account', async () => {
    const { body } = await api().post('/api/v1/auth/register').send(newUser(6));
    const driverId = BigInt(body.me.id);
    const company = await client.company.create({
      data: {
        name: 'Transporte viaje',
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Contacto',
        contactPhone: '099000000',
        contactEmail: 'viaje@test.local',
        billingDay: 1,
      },
    });
    const vehicle = await client.vehicle.create({
      data: { companyId: company.id, licensePlate: 'VIA1234', seats: 20 },
    });
    const route = await client.route.create({
      data: {
        companyId: company.id,
        name: 'Ida',
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
        vehicleId: vehicle.id,
        driverId,
      },
    });
    await client.trip.create({
      data: {
        companyId: company.id,
        routeId: route.id,
        inProgressRouteId: route.id,
        date: new Date('2026-12-16T00:00:00Z'),
        direction: 'OUTBOUND',
        driverId,
        vehicleId: vehicle.id,
        clientId: 'trip-a10',
        startedAt: new Date(),
      },
    });

    const response = await api().delete('/api/v1/me').set(bearer(body.tokens.accessToken)).send({ password: PASSWORD });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('TRIP_IN_PROGRESS');
  });
});
