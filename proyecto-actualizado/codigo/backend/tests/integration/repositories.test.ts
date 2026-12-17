import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { createRepositories, type Repositories } from '../../src/repositories';
import { freshMigratedDatabase } from './helpers/database';

/**
 * Cada repository contra MySQL real: lo que devuelve y lo que queda en la base. Cada caso tiene
 * datos de dos empresas, para probar que nunca sale nada de la otra (RN-08).
 */
let client: PrismaClient;
let repositories: Repositories;
let sequence = 0;
const now = new Date('2026-12-16T12:00:00.000Z');

beforeAll(async () => {
  ({ client } = await freshMigratedDatabase());
  repositories = createRepositories(client);
});

afterAll(async () => {
  await client?.$disconnect();
});

async function person(data: { firstName?: string; lastName?: string; status?: 'ACTIVE' | 'DELETED' } = {}) {
  const n = ++sequence;
  return client.user.create({
    data: {
      email: `persona${n}@test.local`,
      firstName: data.firstName ?? 'Persona',
      lastName: data.lastName ?? String(n).padStart(3, '0'),
      phone: '099000000',
      status: data.status ?? 'ACTIVE',
    },
  });
}

async function company(status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' = 'ACTIVE') {
  const n = ++sequence;
  const row = await client.company.create({
    data: {
      name: `Empresa ${n}`,
      country: 'UY',
      timeZone: 'America/Montevideo',
      contactName: 'Contacto',
      contactPhone: '099000000',
      contactEmail: `empresa${n}@test.local`,
      billingDay: 16,
      status,
    },
  });
  const destination = await client.destination.create({
    data: { companyId: row.id, name: 'Colegio', addressLine: 'Calle 1', lat: '-34.9', lng: '-56.1' },
  });
  const family = await client.family.create({ data: { companyId: row.id, name: `Familia ${n}` } });
  const passenger = (data: { firstName?: string; status?: 'WAITING_FOR_FAMILY' | 'READY' | 'INACTIVE' } = {}) =>
    client.passenger.create({
      data: {
        companyId: row.id,
        familyId: family.id,
        firstName: data.firstName ?? 'Tomás',
        lastName: 'Pérez',
        destinationId: destination.id,
        status: data.status ?? 'READY',
        // Dado de baja: estado INACTIVE y la fecha de la baja (RN-14).
        deactivatedAt: data.status === 'INACTIVE' ? now : null,
      },
    });
  const member = (userId: bigint, role: 'ADMIN' | 'DRIVER', status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') =>
    client.companyMember.create({ data: { companyId: row.id, userId, role, status } });
  return { ...row, scope: { companyId: row.id }, passenger, member };
}

describe('member repository (E-02, RN-07, RN-08, RN-09)', () => {
  it('[RN-08] [E-02] lists the active company only, by last name, with filters and pages', async () => {
    const sur = await company();
    const other = await company();
    const zeta = await person({ lastName: 'Zeta' });
    const alfa = await person({ lastName: 'Alfa' });
    const beta = await person({ lastName: 'Beta' });
    await sur.member(zeta.id, 'ADMIN');
    await sur.member(alfa.id, 'DRIVER');
    await sur.member(beta.id, 'DRIVER', 'INACTIVE');
    await other.member(alfa.id, 'ADMIN');
    const { members } = repositories;

    const all = await members.list(sur.scope, { page: 1, pageSize: 50 });
    expect(all.total).toBe(3);
    expect(all.data.map((m) => [m.lastName, m.role, m.status])).toEqual([
      ['Alfa', 'DRIVER', 'ACTIVE'],
      ['Beta', 'DRIVER', 'INACTIVE'],
      ['Zeta', 'ADMIN', 'ACTIVE'],
    ]);
    expect(all.data[0]).toMatchObject({ userId: alfa.id, email: alfa.email, phone: '099000000', userStatus: 'ACTIVE' });

    const drivers = await members.list(sur.scope, { role: 'DRIVER', status: 'ACTIVE', page: 1, pageSize: 50 });
    expect(drivers).toMatchObject({ total: 1, data: [{ lastName: 'Alfa' }] });
    const page2 = await members.list(sur.scope, { page: 2, pageSize: 2 });
    expect(page2).toMatchObject({ total: 3, data: [{ lastName: 'Zeta' }] });
  });

  it('[RN-08] finds a member, their routes and their trips only in the active company', async () => {
    const sur = await company();
    const other = await company();
    const driver = await person();
    const member = await sur.member(driver.id, 'DRIVER');
    const theirs = await other.member(driver.id, 'DRIVER');
    const route = (companyId: bigint, name: string, driverId: bigint | null) =>
      client.route.create({
        data: {
          companyId,
          name,
          direction: 'OUTBOUND',
          weekdays: 31,
          departureTime: new Date('1970-01-01T07:00:00Z'),
          driverId,
        },
      });
    await route(sur.id, 'Vuelta', driver.id);
    const ida = await route(sur.id, 'Ida', driver.id);
    await route(sur.id, 'Sin conductor', null);
    await route(other.id, 'Otra', driver.id);
    const { members } = repositories;

    expect(await members.findById(sur.scope, member.id)).toMatchObject({ id: member.id, role: 'DRIVER' });
    expect(await members.findById(sur.scope, theirs.id)).toBeNull();
    expect((await members.routesOf(sur.scope, driver.id)).map((r) => r.name)).toEqual(['Ida', 'Vuelta']);

    expect(await members.hasTripInProgress(sur.scope, driver.id)).toBe(false);
    const vehicle = await client.vehicle.create({
      data: { companyId: sur.id, licensePlate: `V ${++sequence}`, seats: 10 },
    });
    const trip = await client.trip.create({
      data: {
        companyId: sur.id,
        routeId: ida.id,
        date: new Date('2026-12-16T00:00:00Z'),
        direction: 'OUTBOUND',
        inProgressRouteId: ida.id,
        driverId: driver.id,
        vehicleId: vehicle.id,
        clientId: crypto.randomUUID(),
        startedAt: now,
      },
    });
    expect(await members.hasTripInProgress(sur.scope, driver.id)).toBe(true);
    expect(await members.hasTripInProgress(other.scope, driver.id)).toBe(false);
    await client.trip.update({ where: { id: trip.id }, data: { status: 'FINISHED', inProgressRouteId: null } });
    expect(await members.hasTripInProgress(sur.scope, driver.id)).toBe(false);
  });

  it('[RN-07] counts the other active administrators whose account is active', async () => {
    const sur = await company();
    const me = await sur.member((await person()).id, 'ADMIN');
    await sur.member((await person()).id, 'ADMIN');
    await sur.member((await person()).id, 'ADMIN', 'INACTIVE');
    await sur.member((await person({ status: 'DELETED' })).id, 'ADMIN');
    await sur.member((await person()).id, 'DRIVER');
    await (await company()).member((await person()).id, 'ADMIN');
    expect(await repositories.members.countOtherActiveAdmins(sur.scope, me.id)).toBe(1);
  });

  it('[RN-07] the company lock serializes changes and rolls back when the work fails', async () => {
    const sur = await company();
    const admin = await sur.member((await person()).id, 'ADMIN');
    const { members } = repositories;
    const order: string[] = [];
    const slow = members.withCompanyLock(sur.scope, async () => {
      order.push('first in');
      await new Promise((resolve) => setTimeout(resolve, 300));
      order.push('first out');
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = members.withCompanyLock(sur.scope, async () => {
      order.push('second');
    });
    await Promise.all([slow, second]);
    expect(order).toEqual(['first in', 'first out', 'second']);

    await expect(
      members.withCompanyLock(sur.scope, async (tx) => {
        await members.applyChanges(sur.scope, admin.id, { status: 'INACTIVE', deactivatedAt: now }, tx);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await client.companyMember.findUniqueOrThrow({ where: { id: admin.id } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('[E-02] [RN-08] applies a change only in the active company; a repeated role is ROLE_TAKEN', async () => {
    const sur = await company();
    const other = await company();
    const someone = await person();
    const driver = await sur.member(someone.id, 'DRIVER');
    await sur.member(someone.id, 'ADMIN');
    const theirs = await other.member(someone.id, 'DRIVER');
    const { members } = repositories;

    const changed = await members.applyChanges(sur.scope, driver.id, { status: 'INACTIVE', deactivatedAt: now });
    expect(changed).toMatchObject({ id: driver.id, status: 'INACTIVE', deactivatedAt: now });
    expect(await members.applyChanges(sur.scope, driver.id, { role: 'ADMIN' })).toBe('ROLE_TAKEN');
    await expect(members.applyChanges(sur.scope, theirs.id, { status: 'INACTIVE' })).rejects.toThrow(
      `company_member ${theirs.id} is not in company ${sur.id}`,
    );
    expect(await client.companyMember.findUniqueOrThrow({ where: { id: theirs.id } })).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('[RN-09] unassigns the routes and vehicles of a driver only in the active company', async () => {
    const sur = await company();
    const other = await company();
    const driver = await person();
    const route = (companyId: bigint) =>
      client.route.create({
        data: {
          companyId,
          name: 'R',
          direction: 'RETURN',
          weekdays: 31,
          departureTime: new Date('1970-01-01T17:00:00Z'),
          driverId: driver.id,
        },
      });
    const vehicle = (companyId: bigint) =>
      client.vehicle.create({
        data: { companyId, licensePlate: `P ${++sequence}`, seats: 12, regularDriverId: driver.id },
      });
    const mine = [await route(sur.id), await route(sur.id)];
    const myVehicle = await vehicle(sur.id);
    const elsewhere = await route(other.id);
    const elsewhereVehicle = await vehicle(other.id);

    const result = await repositories.members.unassignDriver(sur.scope, driver.id);
    expect(result).toEqual({ routeIds: mine.map((r) => r.id), vehicleIds: [myVehicle.id] });
    expect(await client.route.count({ where: { companyId: sur.id, driverId: driver.id } })).toBe(0);
    expect(await client.vehicle.findUniqueOrThrow({ where: { id: myVehicle.id } })).toMatchObject({
      regularDriverId: null,
    });
    expect(await client.route.findUniqueOrThrow({ where: { id: elsewhere.id } })).toMatchObject({
      driverId: driver.id,
    });
    expect(await client.vehicle.findUniqueOrThrow({ where: { id: elsewhereVehicle.id } })).toMatchObject({
      regularDriverId: driver.id,
    });
  });

  it('[E-02] [A-01] activates a role: creates it, or reactivates it and says how it was', async () => {
    const sur = await company();
    const someone = await person();
    const { members } = repositories;

    const created = await members.activateRole(sur.scope, someone.id, 'DRIVER', now);
    expect(created).toMatchObject({
      previousStatus: null,
      member: { role: 'DRIVER', status: 'ACTIVE', createdAt: now },
    });
    await client.companyMember.update({
      where: { id: created.member.id },
      data: { status: 'INACTIVE', deactivatedAt: now },
    });

    const again = await members.activateRole(sur.scope, someone.id, 'DRIVER', new Date('2027-01-01T00:00:00Z'));
    expect(again).toMatchObject({
      previousStatus: 'INACTIVE',
      member: { id: created.member.id, status: 'ACTIVE', deactivatedAt: null, createdAt: now },
    });
    expect(await client.companyMember.count({ where: { userId: someone.id } })).toBe(1);
  });
});

describe('company and company access repositories (P-01, E-01, A-02, A-04, RN-05)', () => {
  it('[P-01] [E-01] creates, reads and changes the company, with its trial end as a date', async () => {
    const { companies } = repositories;
    const created = await companies.create(
      {
        name: 'Sur',
        country: 'UY',
        timeZone: 'America/Montevideo',
        contactName: 'Laura',
        contactPhone: '099',
        contactEmail: `sur${++sequence}@test.local`,
        status: 'TRIAL',
        trialEndsOn: '2027-01-15',
        billingDay: 16,
      },
      now,
    );
    expect(created).toMatchObject({ name: 'Sur', status: 'TRIAL', trialEndsOn: '2027-01-15', createdAt: now });
    const scope = { companyId: created.id };
    expect(await companies.findById(created.id)).toEqual(created);
    expect(await companies.findCurrent(scope)).toEqual(created);
    expect(await companies.findById(999_999n)).toBeNull();

    const updated = await companies.updateCurrent(scope, {
      name: 'Sur SA',
      timeZone: 'America/Argentina/Buenos_Aires',
    });
    expect(updated).toMatchObject({ id: created.id, name: 'Sur SA', timeZone: 'America/Argentina/Buenos_Aires' });
    expect(await client.company.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ name: 'Sur SA' });

    await client.company.update({ where: { id: created.id }, data: { trialEndsOn: null } });
    expect(await companies.findCurrent(scope)).toMatchObject({ trialEndsOn: null });
  });

  it('[A-02] [A-04] [RN-05] the companies of a person: roles and families, only open ones give access', async () => {
    const open = await company('ACTIVE');
    const trial = await company('TRIAL');
    const suspended = await company('SUSPENDED');
    const someone = await person();
    await open.member(someone.id, 'ADMIN');
    await open.member(someone.id, 'DRIVER');
    await suspended.member(someone.id, 'DRIVER');
    const child = await trial.passenger();
    await client.familyMember.create({
      data: { userId: someone.id, passengerId: child.id, type: 'GUARDIAN', invitedBy: someone.id },
    });
    const sibling = await trial.passenger({ firstName: 'Sofía' });
    await client.familyMember.create({
      data: { userId: someone.id, passengerId: sibling.id, type: 'GUARDIAN', invitedBy: someone.id },
    });
    const gone = await open.passenger({ status: 'INACTIVE' });
    await client.familyMember.create({
      data: { userId: someone.id, passengerId: gone.id, type: 'AUTHORIZED', invitedBy: someone.id },
    });
    const { companyAccess } = repositories;

    expect(await companyAccess.accessibleCompanyIds(someone.id)).toEqual(
      [open.id, trial.id].sort((a, b) => Number(a - b)),
    );
    expect(await companyAccess.accessIn(someone.id, open.id)).toEqual({
      companyStatus: 'ACTIVE',
      roles: ['ADMIN', 'DRIVER'],
    });
    expect(await companyAccess.accessIn(someone.id, trial.id)).toEqual({ companyStatus: 'TRIAL', roles: ['GUARDIAN'] });
    expect(await companyAccess.accessIn(someone.id, suspended.id)).toEqual({
      companyStatus: 'SUSPENDED',
      roles: ['DRIVER'],
    });
    expect(await companyAccess.accessIn(someone.id, 999_999n)).toBeNull();
    const listed = await companyAccess.listCompanies(someone.id);
    expect(listed.map((c) => [c.id, c.status, c.roles])).toEqual(
      expect.arrayContaining([
        [open.id, 'ACTIVE', ['ADMIN', 'DRIVER']],
        [trial.id, 'TRIAL', ['GUARDIAN']],
        [suspended.id, 'SUSPENDED', ['DRIVER']],
      ]),
    );
  });

  it('[RN-07] [D-44] the companies where a person is the only active administrator, whatever their status', async () => {
    const alone = await company('SUSPENDED');
    const shared = await company();
    const someone = await person();
    await alone.member(someone.id, 'ADMIN');
    await shared.member(someone.id, 'ADMIN');
    await shared.member((await person()).id, 'ADMIN');
    expect(await repositories.companyAccess.companiesWhereOnlyAdmin(someone.id)).toEqual([alone.id]);
  });
});

describe('invitation, passenger and family repositories (A-01, E-08, F-14, RN-02, RN-08)', () => {
  async function invitationWorld() {
    const sur = await company();
    const other = await company();
    const inviter = await person({ firstName: 'Ana', lastName: 'Pérez' });
    const child = await sur.passenger();
    const create = (data: {
      role?: 'DRIVER' | 'GUARDIAN';
      expiresAt?: Date;
      at?: Date;
      scope?: { companyId: bigint };
    }) =>
      repositories.invitations.create(
        data.scope ?? sur.scope,
        {
          role: data.role ?? 'DRIVER',
          passengerId: data.role === 'GUARDIAN' ? child.id : null,
          name: 'Juan',
          mobilePhone: '099',
          email: null,
          tokenHash: `${++sequence}`.padStart(64, 'h'),
          invitedBy: inviter.id,
          expiresAt: data.expiresAt ?? new Date(now.getTime() + 7 * 86_400_000),
        },
        data.at ?? now,
      );
    return { sur, other, inviter, child, create };
  }

  it('[A-01] [E-08] [RN-08] creates and lists by status, newest first, only in the active company', async () => {
    const { sur, other, inviter, child, create } = await invitationWorld();
    const old = await create({ role: 'GUARDIAN', at: new Date('2026-12-01T00:00:00Z') });
    expect(old).toMatchObject({
      companyId: sur.id,
      passenger: { id: child.id, firstName: 'Tomás', lastName: 'Pérez' },
      inviter: { id: inviter.id, firstName: 'Ana', lastName: 'Pérez' },
      usedAt: null,
      canceledAt: null,
    });
    const expired = await create({ expiresAt: now, at: new Date('2026-12-02T00:00:00Z') });
    const canceled = await create({ at: new Date('2026-12-03T00:00:00Z') });
    await repositories.invitations.cancel(sur.scope, canceled.id, now);
    const accepted = await create({ at: new Date('2026-12-04T00:00:00Z') });
    await repositories.invitations.markUsed(accepted.id, inviter.id, now);
    await create({ scope: other.scope });
    const list = (status?: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'CANCELED', page = 1, pageSize = 50) =>
      repositories.invitations.list(sur.scope, { status, page, pageSize }, now);

    expect((await list()).data.map((i) => i.id)).toEqual([accepted.id, canceled.id, expired.id, old.id]);
    expect((await list('PENDING')).data.map((i) => i.id)).toEqual([old.id]);
    expect((await list('EXPIRED')).data.map((i) => i.id)).toEqual([expired.id]);
    expect((await list('CANCELED')).data.map((i) => i.id)).toEqual([canceled.id]);
    expect((await list('ACCEPTED')).data.map((i) => i.id)).toEqual([accepted.id]);
    expect(await list(undefined, 2, 3)).toMatchObject({ total: 4, data: [{ id: old.id }] });
    expect(
      (await repositories.invitations.list(sur.scope, { invitedBy: 999_999n, page: 1, pageSize: 50 }, now)).total,
    ).toBe(0);
  });

  it('[RN-08] finds by id in the active company, and by token hash in any company', async () => {
    const { sur, other, create } = await invitationWorld();
    const invitation = await create({});
    const stored = await client.invitation.findUniqueOrThrow({ where: { id: invitation.id } });
    expect(await repositories.invitations.findById(sur.scope, invitation.id)).toEqual(invitation);
    expect(await repositories.invitations.findById(other.scope, invitation.id)).toBeNull();
    expect(await repositories.invitations.findByTokenHash(stored.tokenHash)).toEqual({
      ...invitation,
      company: { name: sur.name, status: 'ACTIVE' },
    });
    expect(await repositories.invitations.findByTokenHash('x'.repeat(64))).toBeNull();
  });

  it('[E-08] [E-12] renews and cancels only in the active company', async () => {
    const { sur, other, create } = await invitationWorld();
    const invitation = await create({});
    const later = new Date('2027-01-01T00:00:00Z');
    expect(await repositories.invitations.renew(sur.scope, invitation.id, 'n'.repeat(64), later)).toMatchObject({
      id: invitation.id,
      expiresAt: later,
    });
    expect(await client.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).toMatchObject({
      tokenHash: 'n'.repeat(64),
    });
    await expect(repositories.invitations.renew(other.scope, invitation.id, 'o'.repeat(64), later)).rejects.toThrow(
      `invitation ${invitation.id} is not in company ${other.id}`,
    );
    await expect(repositories.invitations.cancel(other.scope, invitation.id, now)).rejects.toThrow(
      `invitation ${invitation.id} is not in company ${other.id}`,
    );
    expect(await repositories.invitations.cancel(sur.scope, invitation.id, now)).toMatchObject({ canceledAt: now });
  });

  it('[RN-02] marks it used only once, and never if it is canceled or expired', async () => {
    const { sur, inviter, create } = await invitationWorld();
    const invitation = await create({});
    const results = await Promise.all([
      repositories.invitations.markUsed(invitation.id, inviter.id, now),
      repositories.invitations.markUsed(invitation.id, inviter.id, now),
    ]);
    expect(results.sort()).toEqual([false, true]);
    expect(await client.invitation.findUniqueOrThrow({ where: { id: invitation.id } })).toMatchObject({
      usedAt: now,
      usedBy: inviter.id,
    });

    const canceled = await create({});
    await repositories.invitations.cancel(sur.scope, canceled.id, now);
    expect(await repositories.invitations.markUsed(canceled.id, inviter.id, now)).toBe(false);
    const expired = await create({ expiresAt: now });
    expect(await repositories.invitations.markUsed(expired.id, inviter.id, now)).toBe(false);
    expect(await repositories.invitations.markUsed(expired.id, inviter.id, new Date(now.getTime() - 1))).toBe(true);
  });

  it('[RN-08] finds a passenger only in the active company', async () => {
    const { sur, other, child } = await invitationWorld();
    expect(await repositories.passengers.findById(sur.scope, child.id)).toEqual({
      id: child.id,
      firstName: 'Tomás',
      lastName: 'Pérez',
      status: 'READY',
    });
    expect(await repositories.passengers.findById(other.scope, child.id)).toBeNull();
  });

  it('[RN-03] [E-07] [F-14] family links: who is an active guardian, find, create and reactivate', async () => {
    const { sur, other, inviter, child } = await invitationWorld();
    const relative = await person();
    const { familyMembers } = repositories;
    const link = { userId: relative.id, passengerId: child.id, type: 'AUTHORIZED' as const, invitedBy: inviter.id };

    expect(await familyMembers.find(sur.scope, relative.id, child.id)).toBeNull();
    const id = await familyMembers.activate(sur.scope, link, now);
    expect(await client.familyMember.findUniqueOrThrow({ where: { id } })).toMatchObject({
      type: 'AUTHORIZED',
      invitedBy: inviter.id,
      createdAt: now,
      deactivatedAt: null,
    });
    expect(await familyMembers.isActiveGuardian(sur.scope, relative.id, child.id)).toBe(false);

    await client.familyMember.update({ where: { id }, data: { deactivatedAt: now } });
    expect(await familyMembers.find(sur.scope, relative.id, child.id)).toEqual({
      id,
      type: 'AUTHORIZED',
      active: false,
    });
    expect(await familyMembers.activate(sur.scope, { ...link, type: 'GUARDIAN' }, now)).toBe(id);
    expect(await familyMembers.find(sur.scope, relative.id, child.id)).toEqual({ id, type: 'GUARDIAN', active: true });
    expect(await familyMembers.isActiveGuardian(sur.scope, relative.id, child.id)).toBe(true);

    // De otra empresa no existe (RN-08).
    expect(await familyMembers.find(other.scope, relative.id, child.id)).toBeNull();
    expect(await familyMembers.isActiveGuardian(other.scope, relative.id, child.id)).toBe(false);
    await expect(familyMembers.activate(other.scope, link, now)).rejects.toThrow();
    // Un pasajero dado de baja no deja ser responsable activo.
    await client.passenger.update({ where: { id: child.id }, data: { deactivatedAt: now } });
    expect(await familyMembers.isActiveGuardian(sur.scope, relative.id, child.id)).toBe(false);
  });
});

describe('change log, parameters, users and transactions (RN-71, P-09, A-04)', () => {
  it('[RN-71] keeps the row, with ids as text inside the JSON', async () => {
    const sur = await company();
    const someone = await person();
    await repositories.changeLog.record(
      {
        companyId: sur.id,
        userId: someone.id,
        entity: 'company',
        entityId: sur.id,
        action: 'ENTER',
        after: { ids: [1n, 2n] },
      },
      now,
    );
    await repositories.changeLog.record(
      { companyId: null, userId: someone.id, entity: 'user', entityId: someone.id, action: 'UPDATE' },
      now,
    );
    expect(await client.changeLog.findMany({ where: { userId: someone.id }, orderBy: { id: 'asc' } })).toMatchObject([
      {
        companyId: sur.id,
        entity: 'company',
        entityId: sur.id,
        action: 'ENTER',
        before: null,
        after: { ids: ['1', '2'] },
        createdAt: now,
      },
      { companyId: null, entity: 'user', action: 'UPDATE', before: null, after: null },
    ]);
  });

  it('[P-09] reads a parameter, or null if it is not loaded', async () => {
    await client.parameter.upsert({
      where: { key: 'repository_test' },
      update: { value: '15' },
      create: { key: 'repository_test', value: '15', defaultValue: '30', description: 'test' },
    });
    expect(await repositories.parameters.getValue('repository_test')).toBe('15');
    expect(await repositories.parameters.getValue('not_loaded')).toBeNull();
  });

  it('[A-04] keeps the last company chosen, and forgets it', async () => {
    const sur = await company();
    const someone = await person();
    await repositories.users.setActiveCompany(someone.id, sur.id);
    expect(await client.user.findUniqueOrThrow({ where: { id: someone.id } })).toMatchObject({
      activeCompanyId: sur.id,
    });
    await repositories.users.setActiveCompany(someone.id, null);
    expect(await client.user.findUniqueOrThrow({ where: { id: someone.id } })).toMatchObject({ activeCompanyId: null });
  });

  it('runs a unit of work in one transaction: all of it, or nothing', async () => {
    const someone = await person();
    const sur = await company();
    await expect(
      repositories.transactions.run(async (tx) => {
        await repositories.users.setActiveCompany(someone.id, sur.id, tx);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await client.user.findUniqueOrThrow({ where: { id: someone.id } })).toMatchObject({ activeCompanyId: null });
    expect(
      await repositories.transactions.run(async (tx) => {
        await repositories.users.setActiveCompany(someone.id, sur.id, tx);
        return 'done';
      }),
    ).toBe('done');
    expect(await client.user.findUniqueOrThrow({ where: { id: someone.id } })).toMatchObject({
      activeCompanyId: sur.id,
    });
  });
});
