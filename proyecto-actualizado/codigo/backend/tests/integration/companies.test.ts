import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRepositories } from '../../src/repositories';
import { createServices } from '../../src/services';
import { memoryLogger, testClock, testConfig, unlimited } from '../helpers/app';
import { newUser, PASSWORD } from '../helpers/auth';
import { freshMigratedDatabase } from './helpers/database';

describe('companies, active company and members against MySQL', () => {
  let client: PrismaClient;
  let api: () => request.Agent;
  let n = 200;

  beforeAll(async () => {
    let url: string;
    ({ client, url } = await freshMigratedDatabase());
    const { logger } = memoryLogger();
    const config = testConfig({ DATABASE_URL: url });
    const services = createServices(createRepositories(client), {
      config,
      mailer: new MemoryMailer(),
      places: new MemoryPlaceFinder(),
      distances: new MemoryRouteDistances(),
      push: null,
      logger,
      clock: testClock(new Date()),
    });
    const app = createApp({ config, logger, services, rateLimiters: unlimited() });
    api = () => request.agent(app);
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function account() {
    const user = newUser(n++);
    const { body } = await api().post('/api/v1/auth/register').send(user);
    return { id: BigInt(body.me.id), email: user.email, token: body.tokens.accessToken as string };
  }

  /** Registra una empresa y devuelve su administrador con el token ya en ella. */
  async function companyWithAdmin(name: string) {
    const admin = await account();
    const { body } = await api()
      .post('/api/v1/companies')
      .set(bearer(admin.token))
      .send({
        name,
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Contacto',
        contactPhone: '099 000 000',
        contactEmail: `${name.replace(/\W/g, '').toLowerCase()}@test.local`,
      });
    return { companyId: BigInt(body.company.id), admin: { ...admin, token: body.tokens.accessToken as string } };
  }

  /** Suma a la persona con ese rol, como lo hará la invitación, y la hace entrar de nuevo. */
  async function joins(companyId: bigint, role: 'ADMIN' | 'DRIVER') {
    const person = await account();
    const member = await client.companyMember.create({ data: { userId: person.id, companyId, role } });
    const { body } = await api().post('/api/v1/auth/login').send({ email: person.email, password: PASSWORD });
    return { ...person, memberId: member.id, token: body.tokens.accessToken as string };
  }

  it('[P-01] [RN-01] [D-42] registers the company in trial, with its first administrator, and logs it', async () => {
    const { companyId, admin } = await companyWithAdmin('Transportes Sur');

    const company = await client.company.findUniqueOrThrow({ where: { id: companyId } });
    expect(company).toMatchObject({ status: 'TRIAL', contactName: 'Contacto' });
    expect(company.billingDay).toBeGreaterThanOrEqual(1);
    expect(company.trialEndsOn).toBeInstanceOf(Date);
    expect(await client.companyMember.findMany({ where: { companyId } })).toMatchObject([
      { userId: admin.id, role: 'ADMIN', status: 'ACTIVE' },
    ]);
    expect(await client.user.findUniqueOrThrow({ where: { id: admin.id } })).toMatchObject({
      activeCompanyId: companyId,
    });
    expect(await client.changeLog.findFirst({ where: { companyId, action: 'CREATE' } })).toMatchObject({
      entity: 'company',
      userId: admin.id,
    });

    const current = await api().get('/api/v1/companies/current').set(bearer(admin.token));
    expect(current.body).toMatchObject({ id: companyId.toString(), status: 'TRIAL' });
  });

  it('[A-04] [RN-08] switches between its companies; another company answers 404', async () => {
    const first = await companyWithAdmin('Primera');
    const second = await companyWithAdmin('Segunda');
    const foreign = await companyWithAdmin('Ajena');
    await client.companyMember.create({
      data: { userId: first.admin.id, companyId: second.companyId, role: 'DRIVER' },
    });

    const switched = await api()
      .post('/api/v1/auth/active-company')
      .set(bearer(first.admin.token))
      .send({ companyId: second.companyId.toString() });
    expect(switched.status).toBe(200);
    expect(await client.user.findUniqueOrThrow({ where: { id: first.admin.id } })).toMatchObject({
      activeCompanyId: second.companyId,
    });
    const current = await api().get('/api/v1/companies/current').set(bearer(switched.body.tokens.accessToken));
    expect(current.body.id).toBe(second.companyId.toString());

    const refused = await api()
      .post('/api/v1/auth/active-company')
      .set(bearer(first.admin.token))
      .send({ companyId: foreign.companyId.toString() });
    expect(refused.status).toBe(404);
  });

  it('[E-02] [RN-08] lists and shows only members of the active company', async () => {
    const mine = await companyWithAdmin('Con conductor');
    const other = await companyWithAdmin('Otra con conductor');
    const driver = await joins(mine.companyId, 'DRIVER');
    const foreignDriver = await joins(other.companyId, 'DRIVER');

    const list = await api().get('/api/v1/members?role=DRIVER').set(bearer(mine.admin.token));
    expect(list.body).toMatchObject({ total: 1, data: [{ id: driver.memberId.toString() }] });
    const detail = await api().get(`/api/v1/members/${driver.memberId}`).set(bearer(mine.admin.token));
    expect(detail.body).toMatchObject({ role: 'DRIVER', routes: [] });
    const foreign = await api().get(`/api/v1/members/${foreignDriver.memberId}`).set(bearer(mine.admin.token));
    expect(foreign.status).toBe(404);
  });

  it('[RN-07] the only administrator stays; with another one it can leave', async () => {
    const { companyId, admin } = await companyWithAdmin('Un solo admin');
    const adminMember = await client.companyMember.findFirstOrThrow({ where: { companyId, userId: admin.id } });

    const refused = await api().delete(`/api/v1/members/${adminMember.id}`).set(bearer(admin.token));
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('LAST_ADMIN');
    expect(await client.companyMember.findUniqueOrThrow({ where: { id: adminMember.id } })).toMatchObject({
      status: 'ACTIVE',
    });

    await joins(companyId, 'ADMIN');
    const allowed = await api().delete(`/api/v1/members/${adminMember.id}`).set(bearer(admin.token));
    expect(allowed.status).toBe(204);
  });

  it('[RN-07] two administrators removing each other at the same time never leave the company without one', async () => {
    const { companyId, admin } = await companyWithAdmin('Carrera');
    const second = await joins(companyId, 'ADMIN');
    const first = await client.companyMember.findFirstOrThrow({ where: { companyId, userId: admin.id } });

    const results = await Promise.all([
      api().delete(`/api/v1/members/${second.memberId}`).set(bearer(admin.token)),
      api().delete(`/api/v1/members/${first.id}`).set(bearer(second.token)),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([204, 409]);
    expect(await client.companyMember.count({ where: { companyId, role: 'ADMIN', status: 'ACTIVE' } })).toBe(1);
  });

  it('[RN-09] deactivating a driver leaves its routes and vehicles without it and logs it; with a trip in progress it is refused', async () => {
    const { companyId, admin } = await companyWithAdmin('Con recorridos');
    const driver = await joins(companyId, 'DRIVER');
    const vehicle = await client.vehicle.create({
      data: { companyId, licensePlate: 'RUT1234', seats: 20, regularDriverId: driver.id },
    });
    const route = await client.route.create({
      data: {
        companyId,
        name: 'Ida',
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
        vehicleId: vehicle.id,
        driverId: driver.id,
      },
    });
    const trip = await client.trip.create({
      data: {
        companyId,
        routeId: route.id,
        date: new Date('2026-12-16T00:00:00Z'),
        direction: 'OUTBOUND',
        driverId: driver.id,
        vehicleId: vehicle.id,
        clientId: '11111111-2222-3333-4444-555555555555',
        startedAt: new Date(),
        inProgressRouteId: route.id,
      },
    });

    const refused = await api().delete(`/api/v1/members/${driver.memberId}`).set(bearer(admin.token));
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('TRIP_IN_PROGRESS');

    await client.trip.update({ where: { id: trip.id }, data: { status: 'FINISHED', inProgressRouteId: null } });
    const removed = await api().delete(`/api/v1/members/${driver.memberId}`).set(bearer(admin.token));
    expect(removed.status).toBe(204);
    expect(await client.route.findUniqueOrThrow({ where: { id: route.id } })).toMatchObject({ driverId: null });
    expect(await client.vehicle.findUniqueOrThrow({ where: { id: vehicle.id } })).toMatchObject({
      regularDriverId: null,
    });
    const log = await client.changeLog.findFirstOrThrow({
      where: { companyId, entity: 'company_member', entityId: driver.memberId },
    });
    expect(log).toMatchObject({ action: 'DEACTIVATE', userId: admin.id });
    expect(log.after).toMatchObject({
      unassignedRouteIds: [route.id.toString()],
      unassignedVehicleIds: [vehicle.id.toString()],
    });
  });

  it('[E-02] Yo manejo adds the driver role to the administrator', async () => {
    const { companyId, admin } = await companyWithAdmin('Independiente');
    const response = await api().post('/api/v1/members/drive-myself').set(bearer(admin.token));

    expect(response.status).toBe(200);
    expect(
      await client.companyMember.findMany({ where: { companyId, userId: admin.id }, orderBy: { role: 'asc' } }),
    ).toMatchObject([{ role: 'ADMIN' }, { role: 'DRIVER', status: 'ACTIVE' }]);
  });

  it('[P-12] the system administrator enters a company and the entry stays in the change log', async () => {
    const { companyId } = await companyWithAdmin('Visitada');
    await client.company.update({ where: { id: companyId }, data: { status: 'SUSPENDED' } });
    const systemAdmin = await account();
    await client.user.update({ where: { id: systemAdmin.id }, data: { isSystemAdmin: true } });

    const entered = await api().post(`/api/v1/admin/companies/${companyId}/enter`).set(bearer(systemAdmin.token));
    expect(entered.status).toBe(200);
    expect(await client.changeLog.findFirst({ where: { companyId, action: 'ENTER' } })).toMatchObject({
      userId: systemAdmin.id,
      entity: 'company',
      entityId: companyId,
    });
    const members = await api().get('/api/v1/members').set(bearer(entered.body.tokens.accessToken));
    expect(members.status).toBe(200);
  });
});
