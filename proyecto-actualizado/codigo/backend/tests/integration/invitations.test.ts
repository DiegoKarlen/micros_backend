import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { hashToken } from '../../src/lib/tokens';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRepositories } from '../../src/repositories';
import { createServices } from '../../src/services';
import { memoryLogger, testClock, testConfig, unlimited } from '../helpers/app';
import { newUser } from '../helpers/auth';
import { freshMigratedDatabase } from './helpers/database';

const DAY_MS = 24 * 60 * 60 * 1000;
const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;

describe('invitations against MySQL (A-01, F-01, RN-02)', () => {
  let client: PrismaClient;
  let api: () => request.Agent;
  let clock: ReturnType<typeof testClock>;
  let n = 400;

  beforeAll(async () => {
    let url: string;
    ({ client, url } = await freshMigratedDatabase());
    const { logger } = memoryLogger();
    const config = testConfig({ DATABASE_URL: url });
    clock = testClock(new Date());
    const services = createServices(createRepositories(client), {
      config,
      mailer: new MemoryMailer(),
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

  async function account() {
    const user = newUser(n++);
    const { body } = await api().post('/api/v1/auth/register').send(user);
    return { id: BigInt(body.me.id), email: user.email, token: body.tokens.accessToken as string };
  }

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
    const companyId = BigInt(body.company.id);
    const destination = await client.destination.create({
      data: { companyId, name: 'Colegio', addressLine: 'Calle 1', lat: '-34.9', lng: '-56.1' },
    });
    const family = await client.family.create({ data: { companyId, name: 'Pérez' } });
    const passenger = await client.passenger.create({
      data: { companyId, familyId: family.id, firstName: 'Tomás', lastName: 'Pérez', destinationId: destination.id },
    });
    return { companyId, passenger, admin: { ...admin, token: body.tokens.accessToken as string } };
  }

  it('[A-01] [F-01] [A-05] invites a guardian, who creates the account with the link and is linked to the passenger', async () => {
    const { companyId, passenger, admin } = await companyWithAdmin('Invita Familia');
    const created = await api()
      .post('/api/v1/invitations')
      .set(bearer(admin.token))
      .send({ role: 'GUARDIAN', name: 'Marta', mobilePhone: '099 123 456', passengerId: passenger.id.toString() });
    expect(created.status).toBe(201);
    const token = tokenOf(created.body.link);

    const stored = await client.invitation.findUniqueOrThrow({ where: { id: BigInt(created.body.invitation.id) } });
    expect(stored).toMatchObject({ companyId, passengerId: passenger.id, tokenHash: hashToken(token), usedBy: null });
    expect(stored.expiresAt.getTime()).toBe(clock().getTime() + 7 * DAY_MS);

    const preview = await api().get(`/api/v1/invitations/by-token/${token}`);
    expect(preview.body).toMatchObject({ company: { name: 'Invita Familia' }, passenger: { firstName: 'Tomás' } });

    const registered = await api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(n++), invitationToken: token });
    expect(registered.status).toBe(201);
    const userId = BigInt(registered.body.me.id);
    expect(registered.body.me).toMatchObject({
      activeCompanyId: companyId.toString(),
      companies: [expect.objectContaining({ roles: ['GUARDIAN'] })],
    });
    expect(await client.familyMember.findMany({ where: { passengerId: passenger.id } })).toMatchObject([
      { userId, type: 'GUARDIAN', invitedBy: admin.id, deactivatedAt: null },
    ]);
    expect(await client.invitation.findUniqueOrThrow({ where: { id: stored.id } })).toMatchObject({ usedBy: userId });
    const log = await client.changeLog.findMany({ where: { companyId, userId }, orderBy: { id: 'asc' } });
    expect(log.map((row) => [row.entity, row.action])).toEqual([
      ['invitation', 'UPDATE'],
      ['family_member', 'CREATE'],
    ]);

    // Sirve una vez (RN-02).
    const again = await api()
      .post('/api/v1/auth/register')
      .send({ ...newUser(n++), invitationToken: token });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('INVITATION_USED');
  });

  it('[A-01] [A-02] [F-01] someone with an account accepts a driver invitation and keeps their other company', async () => {
    const first = await companyWithAdmin('Primera');
    const { companyId, admin } = await companyWithAdmin('Segunda');
    const created = await api()
      .post('/api/v1/invitations')
      .set(bearer(admin.token))
      .send({ role: 'DRIVER', name: 'Ana', mobilePhone: '099 123 456' });
    const accepted = await api()
      .post('/api/v1/invitations/accept')
      .set(bearer(first.admin.token))
      .send({ token: tokenOf(created.body.link) });

    expect(accepted.status).toBe(200);
    expect(accepted.body.company.id).toBe(companyId.toString());
    expect(
      await client.companyMember.findMany({ where: { userId: first.admin.id }, orderBy: { id: 'asc' } }),
    ).toMatchObject([
      { companyId: first.companyId, role: 'ADMIN', status: 'ACTIVE' },
      { companyId, role: 'DRIVER', status: 'ACTIVE' },
    ]);
    expect(await client.user.findUniqueOrThrow({ where: { id: first.admin.id } })).toMatchObject({
      activeCompanyId: companyId,
    });
  });

  it('[RN-02] [E-08] expired, canceled and renewed links', async () => {
    const { admin } = await companyWithAdmin('Vencimientos');
    const invite = () =>
      api()
        .post('/api/v1/invitations')
        .set(bearer(admin.token))
        .send({ role: 'DRIVER', name: 'Juan', mobilePhone: '099 123 456' });
    const person = await account();

    const canceled = await invite();
    await api().delete(`/api/v1/invitations/${canceled.body.invitation.id}`).set(bearer(admin.token)).expect(204);
    const refused = await api()
      .post('/api/v1/invitations/accept')
      .set(bearer(person.token))
      .send({ token: tokenOf(canceled.body.link) });
    expect(refused.body.error.code).toBe('INVITATION_CANCELED');

    const expiring = await invite();
    await client.invitation.update({
      where: { id: BigInt(expiring.body.invitation.id) },
      data: { expiresAt: new Date(clock().getTime() - 1000) },
    });
    const expired = await api()
      .post('/api/v1/invitations/accept')
      .set(bearer(person.token))
      .send({ token: tokenOf(expiring.body.link) });
    expect(expired.body.error.code).toBe('INVITATION_EXPIRED');

    const listed = await api().get('/api/v1/invitations?status=EXPIRED').set(bearer(admin.token));
    expect(listed.body.data.map((i: { id: string }) => i.id)).toEqual([expiring.body.invitation.id]);

    const renewed = await api()
      .post(`/api/v1/invitations/${expiring.body.invitation.id}/resend`)
      .set(bearer(admin.token));
    expect(renewed.status).toBe(200);
    const accepted = await api()
      .post('/api/v1/invitations/accept')
      .set(bearer(person.token))
      .send({ token: tokenOf(renewed.body.link) });
    expect(accepted.status).toBe(200);
  });
});
