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
  return { ...row, scope: { companyId: row.id }, destination, family, passenger, member };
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
    // De varios conductores en una sola consulta, solo los de la empresa activa (E-02, RN-08).
    const idle = await person();
    const byDriver = await members.routesOfDrivers(sur.scope, [driver.id, idle.id]);
    expect([...byDriver.keys()]).toEqual([driver.id]);
    expect(byDriver.get(driver.id)!.map((r) => [r.name, r.direction, r.status])).toEqual([
      ['Ida', 'OUTBOUND', 'DRAFT'],
      ['Vuelta', 'OUTBOUND', 'DRAFT'],
    ]);
    expect(byDriver.get(driver.id)![0]!.id).toBe(ida.id);
    expect((await members.routesOfDrivers(other.scope, [driver.id])).get(driver.id)!.map((r) => r.name)).toEqual([
      'Otra',
    ]);
    expect((await members.routesOfDrivers(sur.scope, [])).size).toBe(0);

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
      drivingTrip: false,
    });
    expect(await companyAccess.accessIn(someone.id, trial.id)).toEqual({
      companyStatus: 'TRIAL',
      roles: ['GUARDIAN'],
      drivingTrip: false,
    });
    // Conductor de una suspendida, pero sin un viaje en curso (P-02).
    expect(await companyAccess.accessIn(someone.id, suspended.id)).toEqual({
      companyStatus: 'SUSPENDED',
      roles: ['DRIVER'],
      drivingTrip: false,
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
    // La zona horaria de cada empresa sale en la misma consulta (E-09, RNF-19).
    await client.company.update({ where: { id: trial.id }, data: { timeZone: 'America/Santiago' } });
    const zones = (await companyAccess.listCompanies(someone.id)).map((c) => [c.id, c.timeZone]);
    expect(zones).toEqual(
      expect.arrayContaining([
        [open.id, 'America/Montevideo'],
        [trial.id, 'America/Santiago'],
        [suspended.id, 'America/Montevideo'],
      ]),
    );
    expect(zones).toHaveLength(3);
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
    expect(await repositories.passengers.findById(sur.scope, child.id)).toMatchObject({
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

describe('vehicle and destination repositories (E-03, R-14, RN-08, RN-33)', () => {
  it('[E-03] [RN-08] creates and lists vehicles of the active company, by plate, with their regular driver', async () => {
    const sur = await company();
    const other = await company();
    const driver = await person({ firstName: 'Juan', lastName: 'Gómez' });
    const vehicles = repositories.vehicles;

    const created = await vehicles.create(
      sur.scope,
      { licensePlate: 'SBB 2', seats: 15, regularDriverId: driver.id },
      now,
    );
    expect(created).toEqual({
      id: expect.any(BigInt),
      licensePlate: 'SBB 2',
      seats: 15,
      regularDriver: { id: driver.id, firstName: 'Juan', lastName: 'Gómez' },
      active: true,
      createdAt: now,
    });
    await vehicles.create(sur.scope, { licensePlate: 'SAA 1', seats: 10, regularDriverId: null }, now);
    const off = await vehicles.create(sur.scope, { licensePlate: 'SCC 3', seats: 12, regularDriverId: null }, now);
    await vehicles.update(sur.scope, (off as { id: bigint }).id, { active: false });
    await vehicles.create(other.scope, { licensePlate: 'SAA 0', seats: 9, regularDriverId: null }, now);

    const plates = async (filter: { active?: boolean; page?: number; pageSize?: number }) => {
      const { data, total } = await vehicles.list(sur.scope, { page: 1, pageSize: 50, ...filter });
      return { plates: data.map((v) => v.licensePlate), total };
    };
    expect(await plates({})).toEqual({ plates: ['SAA 1', 'SBB 2', 'SCC 3'], total: 3 });
    expect(await plates({ active: true })).toEqual({ plates: ['SAA 1', 'SBB 2'], total: 2 });
    expect(await plates({ active: false })).toEqual({ plates: ['SCC 3'], total: 1 });
    expect(await plates({ page: 2, pageSize: 2 })).toEqual({ plates: ['SCC 3'], total: 3 });

    expect(await vehicles.findById(sur.scope, (created as { id: bigint }).id)).toEqual(created);
    expect(await vehicles.findById(other.scope, (created as { id: bigint }).id)).toBeNull();
  });

  it('[E-03] a plate repeated in the company is PLATE_TAKEN, in another company it is fine', async () => {
    const sur = await company();
    const other = await company();
    const vehicles = repositories.vehicles;
    await vehicles.create(sur.scope, { licensePlate: 'SAA 1', seats: 10, regularDriverId: null }, now);
    const second = await vehicles.create(sur.scope, { licensePlate: 'SAA 2', seats: 10, regularDriverId: null }, now);

    expect(await vehicles.create(sur.scope, { licensePlate: 'SAA 1', seats: 5, regularDriverId: null }, now)).toBe(
      'PLATE_TAKEN',
    );
    expect(await vehicles.update(sur.scope, (second as { id: bigint }).id, { licensePlate: 'SAA 1' })).toBe(
      'PLATE_TAKEN',
    );
    expect(
      await vehicles.create(other.scope, { licensePlate: 'SAA 1', seats: 5, regularDriverId: null }, now),
    ).toMatchObject({
      licensePlate: 'SAA 1',
    });
    // Otro error de la base no se confunde con una matrícula repetida.
    await expect(
      vehicles.create(sur.scope, { licensePlate: 'SAA 9', seats: 5, regularDriverId: 999_999_999n }, now),
    ).rejects.toThrow();
  });

  it('[E-03] [RN-08] updates a vehicle only in the active company', async () => {
    const sur = await company();
    const other = await company();
    const driver = await person();
    const vehicle = (await repositories.vehicles.create(
      sur.scope,
      { licensePlate: 'SAA 1', seats: 10, regularDriverId: driver.id },
      now,
    )) as { id: bigint };

    expect(
      await repositories.vehicles.update(sur.scope, vehicle.id, { seats: 20, regularDriverId: null }),
    ).toMatchObject({
      licensePlate: 'SAA 1',
      seats: 20,
      regularDriver: null,
    });
    await expect(repositories.vehicles.update(other.scope, vehicle.id, { seats: 30 })).rejects.toThrow();
    expect(await client.vehicle.findUnique({ where: { id: vehicle.id } })).toMatchObject({ seats: 20 });
  });

  it('[E-03] the regular driver is an active driver of the company, with an active account', async () => {
    const sur = await company();
    const other = await company();
    const [driver, admin, inactive, deleted, foreign] = await Promise.all([
      person(),
      person(),
      person(),
      person({ status: 'DELETED' }),
      person(),
    ]);
    await sur.member(driver.id, 'DRIVER');
    await sur.member(admin.id, 'ADMIN');
    await sur.member(inactive.id, 'DRIVER', 'INACTIVE');
    await sur.member(deleted.id, 'DRIVER');
    await other.member(foreign.id, 'DRIVER');

    const isDriver = (userId: bigint) => repositories.vehicles.isActiveDriver(sur.scope, userId);
    expect(await isDriver(driver.id)).toBe(true);
    expect(await isDriver(admin.id)).toBe(false);
    expect(await isDriver(inactive.id)).toBe(false);
    expect(await isDriver(deleted.id)).toBe(false);
    expect(await isDriver(foreign.id)).toBe(false);
  });

  it('[R-14] [RN-08] creates destinations and searches them by name, ignoring case and accents', async () => {
    const sur = await company();
    const other = await company();
    const destinations = repositories.destinations;
    // company() ya trae un destino «Colegio».
    const nautico = await destinations.create(
      sur.scope,
      { name: 'Club Náutico', addressLine: 'Rambla 1', lat: -34.912345, lng: -56.123456 },
      now,
    );
    expect(nautico).toEqual({
      id: expect.any(BigInt),
      name: 'Club Náutico',
      addressLine: 'Rambla 1',
      lat: -34.912345,
      lng: -56.123456,
      active: true,
      createdAt: now,
    });
    const ingles = await destinations.create(
      sur.scope,
      { name: 'Colegio Inglés', addressLine: 'Calle 2', lat: 0, lng: 0 },
      now,
    );
    await destinations.update(sur.scope, ingles.id, { active: false });
    await destinations.create(other.scope, { name: 'Colegio Otro', addressLine: 'Calle 3', lat: 0, lng: 0 }, now);

    const names = async (filter: { search?: string; active?: boolean; page?: number; pageSize?: number }) => {
      const { data, total } = await destinations.list(sur.scope, { page: 1, pageSize: 50, ...filter });
      return { names: data.map((d) => d.name), total };
    };
    expect(await names({})).toEqual({ names: ['Club Náutico', 'Colegio', 'Colegio Inglés'], total: 3 });
    expect(await names({ search: 'COLEGIO' })).toEqual({ names: ['Colegio', 'Colegio Inglés'], total: 2 });
    expect(await names({ search: 'nautico' })).toEqual({ names: ['Club Náutico'], total: 1 });
    expect(await names({ search: 'colegio', active: true })).toEqual({ names: ['Colegio'], total: 1 });
    expect(await names({ active: false })).toEqual({ names: ['Colegio Inglés'], total: 1 });
    expect(await names({ page: 2, pageSize: 2 })).toEqual({ names: ['Colegio Inglés'], total: 3 });

    expect(await destinations.findById(sur.scope, nautico.id)).toEqual(nautico);
    expect(await destinations.findById(other.scope, nautico.id)).toBeNull();
  });

  it('[R-14] [RN-08] updates a destination only in the active company', async () => {
    const sur = await company();
    const other = await company();
    const created = await repositories.destinations.create(
      sur.scope,
      { name: 'Club', addressLine: 'Calle 1', lat: -34.9, lng: -56.1 },
      now,
    );
    expect(
      await repositories.destinations.update(sur.scope, created.id, { addressLine: 'Calle 2', lat: -34.8, lng: -56.2 }),
    ).toMatchObject({ name: 'Club', addressLine: 'Calle 2', lat: -34.8, lng: -56.2 });
    await expect(repositories.destinations.update(other.scope, created.id, { name: 'Ajeno' })).rejects.toThrow();
    expect(await client.destination.findUnique({ where: { id: created.id } })).toMatchObject({ name: 'Club' });
  });
});

describe('change log, parameters, users and transactions (RN-71, P-09, A-04)', () => {
  it('[E-09] [RN-08] lists the rows of the company, newest first, with filters, dates and pages', async () => {
    const sur = await company();
    const other = await company();
    const ana = await person({ firstName: 'Ana', lastName: 'Admin' });
    const at = (iso: string) => new Date(iso);
    const record = (companyId: bigint | null, entity: string, entityId: bigint, createdAt: Date) =>
      repositories.changeLog.record(
        { companyId, userId: ana.id, entity, entityId, action: 'UPDATE', before: { n: 1 }, after: { n: 2n } },
        createdAt,
      );
    await record(sur.id, 'company_member', 1n, at('2026-12-10T12:00:00Z'));
    await record(sur.id, 'company_member', 2n, at('2026-12-11T12:00:00Z'));
    await record(sur.id, 'invitation', 1n, at('2026-12-12T12:00:00Z'));
    await record(other.id, 'company_member', 1n, at('2026-12-12T13:00:00Z'));
    await record(null, 'user', ana.id, at('2026-12-12T14:00:00Z'));
    const list = (filter: Partial<Parameters<typeof repositories.changeLog.list>[1]> = {}) =>
      repositories.changeLog.list(sur.scope, { page: 1, pageSize: 50, ...filter });
    const entities = async (filter: Parameters<typeof list>[0]) =>
      (await list(filter)).data.map((row) => `${row.entity}:${row.entityId}`);

    const all = await list();
    expect(all.total).toBe(3);
    expect(all.data[0]).toEqual({
      id: expect.any(BigInt),
      createdAt: at('2026-12-12T12:00:00Z'),
      user: { id: ana.id, firstName: 'Ana', lastName: 'Admin', isSystemAdmin: false },
      entity: 'invitation',
      entityId: 1n,
      passengerId: null,
      passenger: null,
      action: 'UPDATE',
      before: { n: 1 },
      after: { n: '2' },
    });
    expect(await entities({ entity: 'company_member' })).toEqual(['company_member:2', 'company_member:1']);
    expect(await entities({ entity: 'company_member', entityId: 1n })).toEqual(['company_member:1']);
    // from incluido, to excluido.
    expect(await entities({ from: at('2026-12-11T12:00:00Z'), to: at('2026-12-12T12:00:00Z') })).toEqual([
      'company_member:2',
    ]);
    const page = await list({ page: 2, pageSize: 2 });
    expect(page.total).toBe(3);
    expect(page.data.map((row) => row.entityId)).toEqual([1n]);
  });

  it('[E-09] [RN-08] names the families and the team members of the active company, also deactivated', async () => {
    const sur = await company();
    const other = await company();
    const juan = await person({ firstName: 'Juan', lastName: 'Gómez' });
    const driver = await sur.member(juan.id, 'DRIVER', 'INACTIVE');
    const outsider = await other.member(juan.id, 'DRIVER');
    expect(
      await repositories.changeLog.namesOf(sur.scope, {
        familyIds: [sur.family.id, other.family.id],
        memberIds: [driver.id, outsider.id],
      }),
    ).toEqual({
      families: new Map([[sur.family.id, sur.family.name]]),
      members: new Map([[driver.id, 'Juan Gómez']]),
    });
    expect(await repositories.changeLog.namesOf(sur.scope, { familyIds: [], memberIds: [] })).toEqual({
      families: new Map(),
      members: new Map(),
    });
  });

  it('[E-09] keeps the passenger of a change and filters by it', async () => {
    const sur = await company();
    const ana = await person();
    const tomas = await sur.passenger();
    const sofia = await sur.passenger({ firstName: 'Sofía' });
    const tomasName = { firstName: tomas.firstName, lastName: tomas.lastName };
    const record = (entity: string, entityId: bigint, passengerId: bigint | null, minute: number) =>
      repositories.changeLog.record(
        { companyId: sur.id, userId: ana.id, entity, entityId, passengerId, action: 'UPDATE' },
        new Date(Date.UTC(2026, 11, 1, 0, minute)),
      );
    await record('passenger', tomas.id, tomas.id, 1);
    await record('family_member', 9n, tomas.id, 2);
    await record('passenger', sofia.id, sofia.id, 3);
    await record('company', sur.id, null, 4);
    const of = async (passengerId: bigint) =>
      (await repositories.changeLog.list(sur.scope, { passengerId, page: 1, pageSize: 50 })).data.map((row) => [
        row.entity,
        row.passengerId,
      ]);
    expect(await of(tomas.id)).toEqual([
      ['family_member', tomas.id],
      ['passenger', tomas.id],
    ]);
    expect(await of(sofia.id)).toEqual([['passenger', sofia.id]]);
    // El nombre sale con la misma consulta, aunque el pasajero esté dado de baja (E-09).
    await client.passenger.update({ where: { id: sofia.id }, data: { status: 'INACTIVE', deactivatedAt: now } });
    expect(
      (await repositories.changeLog.list(sur.scope, { page: 1, pageSize: 50 })).data.map((row) => row.passenger),
    ).toEqual([null, { firstName: 'Sofía', lastName: tomas.lastName }, tomasName, tomasName]);
    expect(
      await client.changeLog.findMany({
        where: { companyId: sur.id, entity: 'company' },
        select: { passengerId: true },
      }),
    ).toEqual([{ passengerId: null }]);
  });

  it('[E-09] keeps a change made by the system, without user (17/12)', async () => {
    const sur = await company();
    await repositories.changeLog.record(
      {
        companyId: sur.id,
        userId: null,
        entity: 'company',
        entityId: sur.id,
        action: 'UPDATE',
        after: { status: 'ACTIVE' },
      },
      now,
    );
    const { data } = await repositories.changeLog.list(sur.scope, { page: 1, pageSize: 50 });
    expect(data).toEqual([expect.objectContaining({ user: null, entity: 'company', after: { status: 'ACTIVE' } })]);
  });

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

describe('retention repository (H-05, RN-70)', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const ago = (ms: number) => new Date(now.getTime() - ms);

  /** Un viaje de esa fecha, con una parada, un pasajero, su marca, una ubicación y un aviso con su push. */
  async function tripOn(sur: Awaited<ReturnType<typeof company>>, startedAt: Date) {
    const n = ++sequence;
    const driver = await person();
    const vehicle = await client.vehicle.create({
      data: { companyId: sur.id, licensePlate: `SBA${n}`, seats: 20 },
    });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: `Ida ${n}`,
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const trip = await client.trip.create({
      data: {
        companyId: sur.id,
        routeId: route.id,
        date: new Date(startedAt.toISOString().slice(0, 10)),
        direction: 'OUTBOUND',
        status: 'FINISHED',
        driverId: driver.id,
        vehicleId: vehicle.id,
        clientId: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
        startedAt,
      },
    });
    const stop = await client.tripStop.create({
      data: { tripId: trip.id, sortOrder: 1, type: 'ADDRESS', name: 'Casa', lat: '-34.9', lng: '-56.1' },
    });
    const passenger = await sur.passenger();
    const tripPassenger = await client.tripPassenger.create({
      data: { tripId: trip.id, passengerId: passenger.id, homeStopId: stop.id, destinationStopId: stop.id },
    });
    await client.mark.create({
      data: {
        tripPassengerId: tripPassenger.id,
        status: 'BOARDED',
        clientId: `10000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
        capturedAt: startedAt,
        receivedAt: startedAt,
        userId: driver.id,
      },
    });
    await client.location.create({
      data: { tripId: trip.id, lat: '-34.9', lng: '-56.1', capturedAt: startedAt, receivedAt: startedAt },
    });
    const device = await client.device.create({
      data: { userId: driver.id, pushToken: `push-${n}`, platform: 'ANDROID', lastUsedAt: startedAt },
    });
    const notification = await client.notification.create({
      data: {
        userId: driver.id,
        companyId: sur.id,
        type: 'DEPARTED',
        passengerId: passenger.id,
        tripId: trip.id,
        title: 'Salió el micro',
        body: 'Ya salió',
        createdAt: startedAt,
      },
    });
    await client.pushDelivery.create({
      data: { notificationId: notification.id, deviceId: device.id, status: 'SENT', error: '', createdAt: startedAt },
    });
    const message = await client.message.create({
      data: { companyId: sur.id, authorId: driver.id, scope: 'ALL', text: 'Hola', createdAt: startedAt },
    });
    return { trip, passenger, route, vehicle, notification, message };
  }

  it('[H-05] [RN-70] deletes old trips with their stops, passengers, marks and locations, and old notifications', async () => {
    const sur = await company();
    const old = await tripOn(sur, ago(91 * DAY));
    const recent = await tripOn(sur, ago(89 * DAY));
    const before = ago(90 * DAY);

    expect(await repositories.retention.deleteTripsStartedBefore(before)).toBe(1);
    expect(await repositories.retention.deleteNotificationsCreatedBefore(before)).toBe(1);

    const left = await client.trip.findMany({ where: { companyId: sur.id }, select: { id: true } });
    expect(left).toEqual([{ id: recent.trip.id }]);
    const countFor = async (tripId: bigint) => ({
      stops: await client.tripStop.count({ where: { tripId } }),
      passengers: await client.tripPassenger.count({ where: { tripId } }),
      marks: await client.mark.count({ where: { tripPassenger: { tripId } } }),
      locations: await client.location.count({ where: { tripId } }),
      notifications: await client.notification.count({ where: { tripId } }),
    });
    expect(await countFor(old.trip.id)).toEqual({ stops: 0, passengers: 0, marks: 0, locations: 0, notifications: 0 });
    expect(await countFor(recent.trip.id)).toEqual({
      stops: 1,
      passengers: 1,
      marks: 1,
      locations: 1,
      notifications: 1,
    });
    expect(await client.notification.findUnique({ where: { id: old.notification.id } })).toBeNull();
    expect(await client.pushDelivery.count({ where: { notificationId: old.notification.id } })).toBe(0);
    expect(await client.pushDelivery.count({ where: { notificationId: recent.notification.id } })).toBe(1);

    // Lo dado de alta y los mensajes no se borran por antigüedad (RN-70).
    expect(await client.passenger.count({ where: { id: old.passenger.id } })).toBe(1);
    expect(await client.route.count({ where: { id: old.route.id } })).toBe(1);
    expect(await client.vehicle.count({ where: { id: old.vehicle.id } })).toBe(1);
    expect(await client.message.count({ where: { id: old.message.id } })).toBe(1);
  });

  it('[H-05] deletes in batches until nothing old is left', async () => {
    const sur = await company();
    const user = await person();
    await client.notification.createMany({
      data: Array.from({ length: 1001 }, (_, i) => ({
        userId: user.id,
        companyId: sur.id,
        type: 'DELAYED' as const,
        title: `Aviso ${i}`,
        body: 'Demorado',
        createdAt: ago(100 * DAY),
      })),
    });
    expect(await repositories.retention.deleteNotificationsCreatedBefore(ago(90 * DAY))).toBe(1001);
    expect(await client.notification.count({ where: { userId: user.id } })).toBe(0);
  });

  it('[RN-70] cleans expired sessions and reset links, and login attempts older than the limit', async () => {
    const ana = await person();
    const session = (tokenHash: string, expiresAt: Date) =>
      client.session.create({
        data: {
          userId: ana.id,
          tokenFamily: tokenHash.padEnd(36, '0'),
          tokenHash: tokenHash.padEnd(64, '0'),
          expiresAt,
        },
      });
    await session('expired', ago(1));
    await session('justnow', now);
    const alive = await session('alive', new Date(now.getTime() + DAY));
    const reset = (tokenHash: string, expiresAt: Date) =>
      client.passwordResetToken.create({ data: { userId: ana.id, tokenHash: tokenHash.padEnd(64, '0'), expiresAt } });
    await reset('oldreset', ago(1));
    const valid = await reset('newreset', new Date(now.getTime() + 1000));
    const attempt = (email: string, createdAt: Date) =>
      client.loginAttempt.create({ data: { email, ip: '10.0.0.1', succeeded: false, createdAt } });
    await attempt('retention@test.local', ago(DAY + 1));
    await attempt('retention@test.local', ago(DAY - 1));

    expect(await repositories.retention.deleteSessionsExpiredBefore(now)).toBe(2);
    expect(await repositories.retention.deletePasswordResetsExpiredBefore(now)).toBe(1);
    expect(await repositories.retention.deleteLoginAttemptsBefore(ago(DAY))).toBe(1);

    expect(await client.session.findMany({ where: { userId: ana.id }, select: { id: true } })).toEqual([
      { id: alive.id },
    ]);
    expect(await client.passwordResetToken.findMany({ where: { userId: ana.id }, select: { id: true } })).toEqual([
      { id: valid.id },
    ]);
    expect(
      await client.loginAttempt.findMany({ where: { email: 'retention@test.local' }, select: { createdAt: true } }),
    ).toEqual([{ createdAt: ago(DAY - 1) }]);
  });
});

describe('membership repository (P-14, D-42, RN-10, RN-11)', () => {
  const day = (date: string) => new Date(`${date}T00:00:00Z`);

  it('[P-14] finds the trials ending by a day, and ends a trial only once', async () => {
    const trialOn = async (trialEndsOn: string, status: 'TRIAL' | 'ACTIVE' = 'TRIAL') => {
      const created = await company(status);
      await client.company.update({
        where: { id: created.id },
        data: { trialEndsOn: day(trialEndsOn), billingDay: 22 },
      });
      return created;
    };
    const ended = await trialOn('2026-12-16');
    const before = await trialOn('2026-12-01');
    const tomorrow = await trialOn('2026-12-17');
    const active = await trialOn('2026-12-01', 'ACTIVE');
    const mine = new Set([ended.id, before.id, tomorrow.id, active.id]);

    const found = (await repositories.membership.findTrialsEndingBy('2026-12-16')).filter((row) => mine.has(row.id));
    expect(found).toEqual([
      { id: ended.id, timeZone: 'America/Montevideo', trialEndsOn: '2026-12-16', billingDay: 22 },
      { id: before.id, timeZone: 'America/Montevideo', trialEndsOn: '2026-12-01', billingDay: 22 },
    ]);

    expect(await repositories.membership.endTrial(ended.scope)).toBe(true);
    expect(await repositories.membership.endTrial(ended.scope)).toBe(false);
    expect(await repositories.membership.endTrial(active.scope)).toBe(false);
    expect((await client.company.findUniqueOrThrow({ where: { id: ended.id } })).status).toBe('ACTIVE');
    expect((await client.company.findUniqueOrThrow({ where: { id: before.id } })).status).toBe('TRIAL');
  });

  it('[RN-10] [RN-14] counts only the activated passengers that are not deactivated, of that company', async () => {
    const sur = await company();
    const other = await company();
    const activate = async (passenger: { id: bigint }) =>
      client.passenger.update({ where: { id: passenger.id }, data: { activatedAt: now } });
    await activate(await sur.passenger());
    await activate(await sur.passenger({ firstName: 'Sofía', status: 'WAITING_FOR_FAMILY' }));
    await activate(await sur.passenger({ status: 'INACTIVE' }));
    await sur.passenger({ firstName: 'Sin activar' });
    await activate(await other.passenger());
    expect(await repositories.membership.countActivePassengers(sur.scope)).toBe(2);
  });

  it('[RN-10] [RN-11] finds the tier in force that day for that many passengers', async () => {
    // Franjas de 2090, para no cruzarse con las de otros tests.
    const tier = (
      minPassengers: number,
      maxPassengers: number | null,
      priceUsd: string,
      validFrom: string,
      validTo: string | null,
    ) =>
      client.priceTier.create({
        data: {
          minPassengers,
          maxPassengers,
          priceUsd,
          validFrom: day(validFrom),
          validTo: validTo ? day(validTo) : null,
        },
      });
    const old = await tier(1, 10, '30.00', '2090-01-01', '2090-06-30');
    const current = await tier(1, 10, '35.50', '2090-07-01', null);
    const large = await tier(11, null, '80.00', '2090-01-01', null);
    const find = (passengers: number, on: string) => repositories.membership.findPriceTier(passengers, on);

    expect(await find(1, '2090-06-30')).toEqual({ id: old.id, minPassengers: 1, maxPassengers: 10, priceUsd: '30.00' });
    expect(await find(10, '2090-07-01')).toEqual({
      id: current.id,
      minPassengers: 1,
      maxPassengers: 10,
      priceUsd: '35.50',
    });
    expect(await find(11, '2090-01-01')).toEqual({
      id: large.id,
      minPassengers: 11,
      maxPassengers: null,
      priceUsd: '80.00',
    });
    expect(await find(5000, '2090-12-31')).toMatchObject({ id: large.id, priceUsd: '80.00' });
    expect(await find(0, '2090-07-01')).toBeNull();
    expect(await find(11, '2089-12-31')).toBeNull();
  });

  it('[P-14] finds the lowest tier in force that day (17/12)', async () => {
    const tier = (minPassengers: number, validFrom: string, validTo: string | null) =>
      client.priceTier.create({
        data: {
          minPassengers,
          maxPassengers: null,
          priceUsd: '1.00',
          validFrom: day(validFrom),
          validTo: validTo ? day(validTo) : null,
        },
      });
    // Desde 0 pasajeros, para quedar por debajo de las franjas de otros tests.
    const old = await tier(0, '2092-01-01', '2092-06-30');
    const higher = await tier(5, '2092-01-01', null);
    const lowest = await tier(0, '2092-07-01', null);
    expect(await repositories.membership.findLowestPriceTier('2092-06-30')).toEqual({
      id: old.id,
      minPassengers: 0,
      maxPassengers: null,
      priceUsd: '1.00',
    });
    expect(await repositories.membership.findLowestPriceTier('2092-07-01')).toEqual({
      id: lowest.id,
      minPassengers: 0,
      maxPassengers: null,
      priceUsd: '1.00',
    });
    expect(higher.minPassengers).toBe(5);
  });

  it('[D-42] creates the period of the company, once per first day', async () => {
    const sur = await company();
    const tier = await client.priceTier.create({
      data: { minPassengers: 1, maxPassengers: null, priceUsd: '30.00', validFrom: day('2091-01-01') },
    });
    const period = {
      startsOn: '2091-01-22',
      endsOn: '2091-02-21',
      dueOn: '2091-01-22',
      priceTierId: tier.id,
      peakPassengers: 3,
      amountUsd: '30.00',
    };
    await repositories.membership.createPeriod(sur.scope, period);
    await repositories.membership.createPeriod(sur.scope, { ...period, peakPassengers: 9 });
    const rows = await client.membershipPeriod.findMany({ where: { companyId: sur.id } });
    expect(
      rows.map((row) => ({
        startsOn: row.startsOn,
        endsOn: row.endsOn,
        dueOn: row.dueOn,
        priceTierId: row.priceTierId,
        peakPassengers: row.peakPassengers,
        amountUsd: row.amountUsd.toFixed(2),
        status: row.status,
      })),
    ).toEqual([
      {
        startsOn: day('2091-01-22'),
        endsOn: day('2091-02-21'),
        dueOn: day('2091-01-22'),
        priceTierId: tier.id,
        peakPassengers: 3,
        amountUsd: '30.00',
        status: 'IN_PROGRESS',
      },
    ]);
  });
});

describe('passenger repository (E-04, E-12, E-16, RN-08, RN-20)', () => {
  const data = { firstName: 'Tomás', lastName: 'Pérez', ridesOutbound: true, ridesReturn: false };

  it('[E-04] [E-12] [RN-08] creates, finds and lists only in the active company', async () => {
    const [sur, other] = [await company(), await company()];
    const { passengers } = repositories;
    const base = { ...data, familyId: sur.family.id, destinationId: sur.destination.id };
    const tomas = await passengers.create(sur.scope, base, now);
    expect(tomas).toEqual({
      id: tomas.id,
      familyId: sur.family.id,
      ...data,
      documentNumber: null,
      status: 'WAITING_FOR_FAMILY',
      destination: { id: sur.destination.id, name: 'Colegio' },
      activatedAt: null,
      deactivatedAt: null,
      createdAt: now,
    });
    expect(await passengers.findById(sur.scope, tomas.id)).toEqual(tomas);
    expect(await passengers.findById(other.scope, tomas.id)).toBeNull();

    const ana = await passengers.create(sur.scope, { ...base, firstName: 'Ana' }, now);
    const zoe = await sur.passenger({ firstName: 'Zoe', status: 'INACTIVE' });
    await other.passenger();
    const list = async (filter: object) => {
      const result = await passengers.list(sur.scope, { page: 1, pageSize: 50, ...filter });
      return [result.total, result.data.map((one) => one.id)];
    };
    expect(await list({})).toEqual([3, [ana.id, tomas.id, zoe.id]]);
    expect(await list({ status: 'INACTIVE' })).toEqual([1, [zoe.id]]);
    expect(await list({ destinationId: other.destination.id })).toEqual([0, []]);
    expect(await list({ ids: [tomas.id] })).toEqual([1, [tomas.id]]);
    expect(await list({ ids: [] })).toEqual([0, []]);
    expect(await list({ page: 2, pageSize: 2 })).toEqual([3, [zoe.id]]);
    const siblings = await passengers.listByFamily(sur.scope, sur.family.id);
    expect(siblings.map((one) => one.id)).toEqual([tomas.id, ana.id, zoe.id]);
    expect(await passengers.listByFamily(other.scope, sur.family.id)).toEqual([]);
  });

  it('[RN-20] the document is unique in each company', async () => {
    const [sur, other] = [await company(), await company()];
    const { passengers } = repositories;
    const [tomas, ana, foreign] = [await sur.passenger(), await sur.passenger(), await other.passenger()];
    const changes = { documentNumber: '51234567' };
    expect(await passengers.update(sur.scope, tomas.id, changes)).toMatchObject({ id: tomas.id, ...changes });
    expect(await passengers.update(sur.scope, ana.id, changes)).toBe('DOCUMENT_TAKEN');
    expect(await passengers.update(other.scope, foreign.id, changes)).toMatchObject(changes);
    // Cualquier otro error sale tal cual, por ejemplo cambiar uno de otra empresa.
    await expect(passengers.update(sur.scope, foreign.id, { firstName: 'X' })).rejects.toMatchObject({ code: 'P2025' });
  });

  it('[E-16] leaves its routes and stops, and nobody else does', async () => {
    const sur = await company();
    const user = await person();
    const [tomas, ana] = [await sur.passenger(), await sur.passenger()];
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: 'Ida',
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const place = { addressLine: 'Calle 1', lat: '-34.9', lng: '-56.1' };
    const address = await client.address.create({
      data: { familyId: sur.family.id, shortName: 'Casa', createdBy: user.id, ...place },
    });
    const stop = await client.stop.create({
      data: { routeId: route.id, sortOrder: 1, name: 'Casa', minutesFromDeparture: 5, ...place },
    });
    for (const passengerId of [tomas.id, ana.id]) {
      await client.routeAssignment.create({ data: { routeId: route.id, passengerId, createdBy: user.id } });
      await client.stopPassenger.create({ data: { stopId: stop.id, passengerId, addressId: address.id } });
    }
    const { routes, families, addresses } = repositories;
    expect(await addresses.isInUse(sur.scope, address.id, '2026-12-16')).toBe(true);
    expect(await routes.unassign({ companyId: sur.id + 1n }, tomas.id, undefined, now)).toEqual([]);
    expect(await routes.unassign(sur.scope, tomas.id, undefined, now)).toEqual([route.id]);
    expect(await routes.unassign(sur.scope, tomas.id, undefined, now)).toEqual([]);
    const assignments = await client.routeAssignment.findMany({ where: { routeId: route.id }, orderBy: { id: 'asc' } });
    expect(assignments.map((one) => one.deactivatedAt)).toEqual([now, null]);
    const link = { passengerId: tomas.id, addressId: address.id };
    await routes.unlinkPassenger({ companyId: sur.id + 1n }, stop.id, link);
    expect(await client.stopPassenger.count({ where: { stopId: stop.id } })).toBe(2);
    await routes.unlinkPassenger(sur.scope, stop.id, link);
    const stops = await client.stopPassenger.findMany({ where: { stopId: stop.id } });
    expect(stops.map((one) => one.passengerId)).toEqual([ana.id]);

    // Ana sigue: la familia tiene alguien en un recorrido (RN-23), hasta el último día de la asignación.
    expect(await families.isAssigned(sur.scope, sur.family.id, '2026-12-16')).toBe(true);
    expect(await families.isAssigned({ companyId: sur.id + 1n }, sur.family.id, '2026-12-16')).toBe(false);
    const where = { id: assignments[1]!.id };
    await client.routeAssignment.update({ where, data: { endDate: new Date('2026-12-16') } });
    expect(await families.isAssigned(sur.scope, sur.family.id, '2026-12-16')).toBe(true);
    expect(await families.isAssigned(sur.scope, sur.family.id, '2026-12-17')).toBe(false);
  });
});

describe('family and family member repositories (E-06, F-14, RN-26)', () => {
  it('[RN-08] a family is found only in its company', async () => {
    const [sur, other] = [await company(), await company()];
    const { families } = repositories;
    const family = await families.create(sur.scope, 'Familia Sosa', now);
    expect(family).toEqual({ id: family.id, name: 'Familia Sosa' });
    expect(await families.findById(sur.scope, family.id)).toEqual(family);
    expect(await families.findById(other.scope, family.id)).toBeNull();
  });

  it('[F-14] [E-07] lists and removes the active members of a passenger', async () => {
    const [sur, other] = [await company(), await company()];
    const { familyMembers } = repositories;
    const [granny, mother, gone] = [await person(), await person(), await person()];
    const [tomas, inactive] = [await sur.passenger(), await sur.passenger({ status: 'INACTIVE' })];
    const link = (userId: bigint, passengerId: bigint, type: 'GUARDIAN' | 'AUTHORIZED') =>
      familyMembers.activate(sur.scope, { userId, passengerId, type, invitedBy: mother.id }, now);
    const grannyId = await link(granny.id, tomas.id, 'AUTHORIZED');
    const motherId = await link(mother.id, tomas.id, 'GUARDIAN');
    const inactiveId = await link(mother.id, inactive.id, 'GUARDIAN');
    await familyMembers.deactivate(sur.scope, await link(gone.id, tomas.id, 'GUARDIAN'), now);

    const record = (user: { id: bigint; firstName: string; lastName: string; phone: string }) => ({
      userId: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
    });
    // Primero los responsables, aunque la abuela se sumó antes.
    expect(await familyMembers.listActive(sur.scope, [tomas.id])).toEqual([
      { id: motherId, passengerId: tomas.id, type: 'GUARDIAN', ...record(mother) },
      { id: grannyId, passengerId: tomas.id, type: 'AUTHORIZED', ...record(granny) },
    ]);
    const both = await familyMembers.listActive(sur.scope, [tomas.id, inactive.id]);
    expect(both.map((one) => one.id)).toEqual([motherId, inactiveId, grannyId]);
    expect(await familyMembers.listActive(other.scope, [tomas.id])).toEqual([]);

    // El dado de baja no lo ve (E-16).
    expect(await familyMembers.activeLinks(sur.scope, mother.id)).toEqual([
      { passengerId: tomas.id, type: 'GUARDIAN' },
    ]);
    expect(await familyMembers.activeLinks(other.scope, mother.id)).toEqual([]);
    expect(await familyMembers.activeLinks(sur.scope, gone.id)).toEqual([]);
    await expect(familyMembers.deactivate(other.scope, grannyId, now)).rejects.toMatchObject({ code: 'P2025' });
    await familyMembers.deactivate(sur.scope, grannyId, now);
    expect(await familyMembers.activeLinks(sur.scope, granny.id)).toEqual([]);
  });

  it('[E-06] [E-15] finds the last open guardian invitation of a family, and those of a passenger', async () => {
    const [sur, other] = [await company(), await company()];
    const inviter = await person();
    const { invitations, families } = repositories;
    const [tomas, ana] = [await sur.passenger(), await sur.passenger({ firstName: 'Ana' })];
    const invite = (passengerId: bigint, name: string, role: 'GUARDIAN' | 'AUTHORIZED' = 'GUARDIAN') =>
      invitations.create(
        sur.scope,
        {
          role,
          passengerId,
          name,
          mobilePhone: '099',
          email: null,
          tokenHash: `family-${++sequence}`.padEnd(64, '0'),
          invitedBy: inviter.id,
          // Ya vencida: el contacto sirve igual.
          expiresAt: new Date('2026-12-01T00:00:00Z'),
        },
        now,
      );
    const first = await invite(tomas.id, 'Mamá');
    const second = await invite(ana.id, 'Papá');
    await invite(ana.id, 'Abuela', 'AUTHORIZED');
    const open = async (scope = sur.scope, familyId = sur.family.id) =>
      (await invitations.findOpenForFamily(scope, familyId))?.name ?? null;
    expect(await open()).toBe('Papá');
    expect(await open(other.scope)).toBeNull();
    expect(await open(sur.scope, (await families.create(sur.scope, 'Otra', now)).id)).toBeNull();
    await invitations.cancel(sur.scope, second.id, now);
    expect(await open()).toBe('Mamá');
    await client.invitation.update({ where: { id: first.id }, data: { usedAt: now, usedBy: inviter.id } });
    expect(await open()).toBeNull();

    const sent = await invitations.list(sur.scope, { passengerId: ana.id, page: 1, pageSize: 50 }, now);
    expect(sent.data.map((one) => one.name)).toEqual(['Abuela', 'Papá']);
  });
});

describe('address repository (E-05, E-14, RN-23)', () => {
  const place = { addressLine: 'Rivera 2100', lat: -34.900123, lng: -56.160456 };
  const moved = { addressLine: 'Comercio 1200', lat: -34.8923, lng: -56.1402 };

  it('[E-05] [RN-08] creates, changes and lists the active addresses of a family of the company', async () => {
    const [sur, other] = [await company(), await company()];
    const user = await person();
    const { addresses } = repositories;
    const data = { shortName: 'Casa', ...place, status: 'ACCEPTED' as const, createdBy: user.id };
    const home = await addresses.create(sur.scope, sur.family.id, data, now);
    expect(home).toEqual({
      id: home.id,
      familyId: sur.family.id,
      shortName: 'Casa',
      ...place,
      status: 'ACCEPTED',
      pendingChange: null,
      createdAt: now,
    });
    expect((await client.address.findUniqueOrThrow({ where: { id: home.id } })).createdBy).toBe(user.id);
    await expect(addresses.create(other.scope, sur.family.id, data, now)).rejects.toMatchObject({ code: 'P2025' });
    const granny = await addresses.create(sur.scope, sur.family.id, { ...data, shortName: 'Abuela' }, now);

    expect(await addresses.findById(sur.scope, home.id)).toEqual(home);
    expect(await addresses.findById(other.scope, home.id)).toBeNull();
    expect(await addresses.update(sur.scope, home.id, moved)).toEqual({ ...home, ...moved });
    await expect(addresses.update(other.scope, home.id, moved)).rejects.toMatchObject({ code: 'P2025' });
    const ids = async (scope = sur.scope) => (await addresses.listByFamily(scope, sur.family.id)).map((one) => one.id);
    expect(await ids()).toEqual([home.id, granny.id]);
    expect(await ids(other.scope)).toEqual([]);
    await addresses.update(sur.scope, home.id, { active: false });
    expect(await ids()).toEqual([granny.id]);
    expect(await addresses.findById(sur.scope, home.id)).toBeNull();
  });

  it('[E-14] [RN-23] a pending change has no resolver until the company resolves it, once', async () => {
    const [sur, other] = [await company(), await company()];
    const user = await person();
    const { addresses } = repositories;
    const data = { shortName: 'Casa', ...place, status: 'ACCEPTED' as const, createdBy: user.id };
    const home = await addresses.create(sur.scope, sur.family.id, data, now);
    const granny = await addresses.create(sur.scope, sur.family.id, { ...data, status: 'PENDING' }, now);
    await addresses.requestChange(sur.scope, home.id, moved, user.id, now);
    await addresses.requestChange(sur.scope, granny.id, place, user.id, now);
    await expect(addresses.requestChange(other.scope, home.id, moved, user.id, now)).rejects.toMatchObject({
      code: 'P2025',
    });

    const rows = await client.addressChange.findMany({ where: { addressId: home.id } });
    expect(rows).toMatchObject([{ status: 'PENDING', resolvedBy: null, resolvedAt: null }]);
    const id = rows[0]!.id;
    const pendingHome = { ...home, pendingChange: { id, ...moved } };
    expect(await addresses.findById(sur.scope, home.id)).toEqual(pendingHome);
    const change = {
      id,
      requested: moved,
      requestedBy: { id: user.id, firstName: user.firstName, lastName: user.lastName },
      family: { id: sur.family.id, name: sur.family.name },
      address: pendingHome,
      createdAt: now,
    };
    expect(await addresses.findPendingChange(sur.scope, id)).toEqual(change);
    expect(await addresses.findPendingChange(other.scope, id)).toBeNull();
    expect(await addresses.listPendingChanges(sur.scope, { page: 1, pageSize: 1 })).toEqual({
      data: [change],
      total: 2,
    });
    const second = await addresses.listPendingChanges(sur.scope, { page: 2, pageSize: 1 });
    expect(second.data.map((one) => one.address.id)).toEqual([granny.id]);
    expect(await addresses.listPendingChanges(other.scope, { page: 1, pageSize: 50 })).toEqual({ data: [], total: 0 });

    const result = { status: 'ACCEPTED' as const, resolvedBy: user.id, resolvedAt: now };
    expect(await addresses.resolveChange(other.scope, id, result)).toBe(false);
    expect(await addresses.resolveChange(sur.scope, id, result)).toBe(true);
    expect(await addresses.resolveChange(sur.scope, id, { ...result, status: 'REJECTED' })).toBe(false);
    expect(await client.addressChange.findUniqueOrThrow({ where: { id } })).toMatchObject(result);
    expect(await addresses.findById(sur.scope, home.id)).toEqual(home);
  });

  it('[F-11] saves, lists, shortens and cancels absences, only of the active company', async () => {
    const [sur, other] = [await company(), await company()];
    const user = await person();
    const { absences } = repositories;
    const tomas = await sur.passenger();
    const createdAt = new Date('2026-12-16T12:00:00.000Z');
    const data = { passengerId: tomas.id, source: 'FAMILY' as const, createdBy: user.id, createdAt };
    const range = await absences.create(sur.scope, {
      ...data,
      startDate: '2026-12-17',
      endDate: '2026-12-20',
      direction: 'BOTH',
    });
    expect(range).toEqual({
      id: expect.any(BigInt),
      passengerId: tomas.id,
      startDate: '2026-12-17',
      endDate: '2026-12-20',
      direction: 'BOTH',
      source: 'FAMILY',
      createdAt,
    });
    const today = await absences.create(sur.scope, {
      ...data,
      startDate: '2026-12-16',
      endDate: '2026-12-16',
      direction: 'RETURN',
      source: 'COMPANY',
    });
    const past = await absences.create(sur.scope, {
      ...data,
      startDate: '2026-12-10',
      endDate: '2026-12-15',
      direction: 'OUTBOUND',
    });
    await expect(
      absences.create(other.scope, { ...data, startDate: '2026-12-16', endDate: '2026-12-16', direction: 'BOTH' }),
    ).rejects.toMatchObject({ code: 'P2025' });

    const ids = async (from = '2026-12-16') =>
      (await absences.listFrom(sur.scope, tomas.id, from)).map((one) => one.id);
    expect(await ids()).toEqual([today.id, range.id]);
    expect(await ids('2026-12-15')).toEqual([past.id, today.id, range.id]);
    expect(await absences.listFrom(other.scope, tomas.id, '2026-12-01')).toEqual([]);
    expect(await absences.find(sur.scope, tomas.id, range.id)).toEqual(range);
    expect(await absences.find(sur.scope, tomas.id + 1n, range.id)).toBeNull();
    expect(await absences.find(other.scope, tomas.id, range.id)).toBeNull();

    await absences.setEndDate(other.scope, range.id, '2026-12-17');
    await absences.cancel(other.scope, today.id, createdAt);
    expect(await ids()).toEqual([today.id, range.id]);
    await absences.setEndDate(sur.scope, range.id, '2026-12-18');
    expect((await absences.find(sur.scope, tomas.id, range.id))!.endDate).toBe('2026-12-18');
    await absences.cancel(sur.scope, today.id, createdAt);
    expect(await ids()).toEqual([range.id]);
    expect(await absences.find(sur.scope, tomas.id, today.id)).toBeNull();
    expect((await client.absence.findUniqueOrThrow({ where: { id: today.id } })).canceledAt).toEqual(createdAt);
  });

  it('[F-19] saves, lists and cancels addresses by date, only of the active company', async () => {
    const [sur, other] = [await company(), await company()];
    const user = await person();
    const { addresses, addressesByDate } = repositories;
    const tomas = await sur.passenger();
    const createdAt = new Date('2026-12-16T12:00:00.000Z');
    const location = { addressLine: 'Calle Abuela 10', lat: -34.9, lng: -56.15 };
    const granny = await addresses.create(
      sur.scope,
      sur.family.id,
      { ...location, shortName: 'Abuela', status: 'ACCEPTED' as const, createdBy: user.id },
      createdAt,
    );
    const data = { passengerId: tomas.id, addressId: granny.id, createdBy: user.id, createdAt };
    const back = await addressesByDate.create(sur.scope, { ...data, date: '2026-12-17', direction: 'RETURN' });
    expect(back).toEqual({
      id: expect.any(BigInt),
      passengerId: tomas.id,
      date: '2026-12-17',
      direction: 'RETURN',
      address: { id: granny.id, shortName: 'Abuela', addressLine: 'Calle Abuela 10' },
      createdAt,
    });
    const there = await addressesByDate.create(sur.scope, { ...data, date: '2026-12-17', direction: 'OUTBOUND' });
    const today = await addressesByDate.create(sur.scope, { ...data, date: '2026-12-16', direction: 'RETURN' });
    const past = await addressesByDate.create(sur.scope, { ...data, date: '2026-12-15', direction: 'OUTBOUND' });
    await expect(
      addressesByDate.create(other.scope, { ...data, date: '2026-12-16', direction: 'OUTBOUND' }),
    ).rejects.toMatchObject({ code: 'P2025' });

    const ids = async (from = '2026-12-16') =>
      (await addressesByDate.listFrom(sur.scope, tomas.id, from)).map((one) => one.id);
    // Por fecha, y la ida antes que la vuelta.
    expect(await ids()).toEqual([today.id, there.id, back.id]);
    expect(await ids('2026-12-15')).toEqual([past.id, today.id, there.id, back.id]);
    expect(await addressesByDate.listFrom(other.scope, tomas.id, '2026-12-01')).toEqual([]);
    expect(await addressesByDate.find(sur.scope, tomas.id, back.id)).toEqual(back);
    expect(await addressesByDate.find(sur.scope, tomas.id + 1n, back.id)).toBeNull();
    expect(await addressesByDate.find(other.scope, tomas.id, back.id)).toBeNull();

    await addressesByDate.cancel(other.scope, today.id, createdAt);
    expect(await ids()).toEqual([today.id, there.id, back.id]);
    await addressesByDate.cancel(sur.scope, today.id, createdAt);
    expect(await ids()).toEqual([there.id, back.id]);
    expect(await addressesByDate.find(sur.scope, tomas.id, today.id)).toBeNull();
    expect((await client.addressByDate.findUniqueOrThrow({ where: { id: today.id } })).canceledAt).toEqual(createdAt);
    // El día del viaje lo lee la ruta (RN-27).
    const exceptions = await repositories.routes.exceptionsOn(sur.scope, [tomas.id], 'OUTBOUND', '2026-12-17');
    expect(exceptions.addresses).toEqual(new Map([[tomas.id, granny.id]]));
  });

  it('[C-01] saves the fee settings of the active company and turns the module on and off', async () => {
    const [sur, other] = [await company(), await company()];
    const { fees } = repositories;
    expect(await fees.settings(sur.scope)).toEqual({ enabled: false, enabledOn: null, settings: null });
    const settings = {
      dueDay: 5,
      reminderDaysBefore: 2,
      remindOnDueDay: false,
      repeatEveryDays: 7,
      reminderTime: '18:30',
      reminderText: 'Vence la cuota.',
      driverPermission: 'VIEW_AND_RECORD' as const,
    };
    await fees.saveSettings(sur.scope, { enabled: true, enabledOn: '2026-12-29', settings });
    expect(await fees.settings(sur.scope)).toEqual({ enabled: true, enabledOn: '2026-12-29', settings });
    const later = { ...settings, dueDay: 28, reminderTime: '00:00' };
    await fees.saveSettings(sur.scope, { enabled: false, enabledOn: '2026-12-29', settings: later });
    expect(await fees.settings(sur.scope)).toEqual({ enabled: false, enabledOn: '2026-12-29', settings: later });
    expect(await fees.settings(other.scope)).toEqual({ enabled: false, enabledOn: null, settings: null });
  });

  it('[C-02] [C-04] [C-10] a family with its children, due day and payments, newest first; undoing only once', async () => {
    const [sur, other] = [await company(), await company()];
    const { fees } = repositories;
    const admin = await person({ firstName: 'Marta', lastName: 'Gómez' });
    const leo = await sur.passenger({ firstName: 'Leo', status: 'READY' });
    const ana = await sur.passenger({ firstName: 'Ana' });
    const activatedAt = new Date('2026-11-20T12:00:00.000Z');
    await client.passenger.update({ where: { id: leo.id }, data: { activatedAt } });
    const at = (minute: number) => new Date(`2026-12-29T12:${String(minute).padStart(2, '0')}:00.000Z`);
    const data = { familyId: sur.family.id, paidOn: '2026-12-29', recordedBy: admin.id };
    const november = await fees.createPayment(sur.scope, {
      ...data,
      month: '2026-11',
      note: 'Efectivo',
      createdAt: at(1),
    });
    expect(november).toEqual({
      id: expect.any(BigInt),
      familyId: sur.family.id,
      month: '2026-11',
      paidOn: '2026-12-29',
      note: 'Efectivo',
      recordedBy: { id: admin.id, firstName: 'Marta', lastName: 'Gómez' },
      createdAt: at(1),
      undoneAt: null,
    });
    const december = await fees.createPayment(sur.scope, { ...data, month: '2026-12', note: null, createdAt: at(2) });
    await expect(
      fees.createPayment(other.scope, { ...data, month: '2027-01', note: null, createdAt: at(3) }),
    ).rejects.toMatchObject({ code: 'P2025' });

    await fees.setDueDay(sur.scope, sur.family.id, 5);
    await fees.setDueDay(other.scope, sur.family.id, 20);
    expect(await fees.familyFee(sur.scope, sur.family.id)).toEqual({
      id: sur.family.id,
      name: sur.family.name,
      feeDueDay: 5,
      passengers: [
        { id: ana.id, firstName: 'Ana', lastName: ana.lastName, activatedAt: null, deactivatedAt: null },
        { id: leo.id, firstName: 'Leo', lastName: leo.lastName, activatedAt, deactivatedAt: null },
      ],
      payments: [december, november],
    });
    expect(await fees.familyFee(other.scope, sur.family.id)).toBeNull();

    expect(await fees.findPayment(sur.scope, november.id)).toEqual(november);
    expect(await fees.findPayment(other.scope, november.id)).toBeNull();
    expect(await fees.undoPayment(other.scope, november.id, at(4))).toBe(false);
    expect(await fees.undoPayment(sur.scope, november.id, at(4))).toBe(true);
    expect(await fees.undoPayment(sur.scope, november.id, at(5))).toBe(false);
    expect(await fees.findPayment(sur.scope, november.id)).toEqual({ ...november, undoneAt: at(4) });
    await fees.setDueDay(sur.scope, sur.family.id, null);
    expect((await fees.familyFee(sur.scope, sur.family.id))!.feeDueDay).toBeNull();
    // Bloquear la familia dentro de una transacción no falla.
    await repositories.transactions.run((tx) => fees.lockFamily(sur.scope, sur.family.id, tx));
  });

  it('[C-05] [C-12] lists the families with an active child, by name, by route and by driver', async () => {
    const [sur, other] = [await company(), await company()];
    const { fees } = repositories;
    const [driver, admin] = [await person(), await person()];
    const activatedAt = new Date('2026-11-20T12:00:00.000Z');
    const familyWith = async (name: string, data: { activatedAt?: Date | null; deactivatedAt?: Date } = {}) => {
      const family = await client.family.create({ data: { companyId: sur.id, name } });
      const passenger = await client.passenger.create({
        data: {
          companyId: sur.id,
          familyId: family.id,
          firstName: name,
          lastName: 'Pérez',
          destinationId: sur.destination.id,
          status: 'READY',
          activatedAt,
          ...data,
        },
      });
      return { family, passenger };
    };
    const zeta = await familyWith('Zeta');
    await familyWith('Alfa');
    await familyWith('Sin activar', { activatedAt: null });
    await familyWith('De baja', { deactivatedAt: activatedAt });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: 'Ida',
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
        driverId: driver.id,
      },
    });
    await client.routeAssignment.create({
      data: { routeId: route.id, passengerId: zeta.passenger.id, createdBy: admin.id },
    });
    const data = { familyId: zeta.family.id, paidOn: '2026-12-01', recordedBy: admin.id, note: null };
    const paid = await fees.createPayment(sur.scope, {
      ...data,
      month: '2026-11',
      createdAt: new Date('2026-12-01T12:00:00Z'),
    });
    const undone = await fees.createPayment(sur.scope, {
      ...data,
      month: '2026-12',
      createdAt: new Date('2026-12-02T12:00:00Z'),
    });
    await fees.undoPayment(sur.scope, undone.id, new Date());

    const all = await fees.familyFees(sur.scope, {});
    expect(all.map((one) => one.name)).toEqual(['Alfa', 'Zeta']);
    expect(all[1]).toEqual({
      id: zeta.family.id,
      name: 'Zeta',
      feeDueDay: null,
      passengers: [{ id: zeta.passenger.id, firstName: 'Zeta', lastName: 'Pérez', activatedAt, deactivatedAt: null }],
      // Solo los pagos sin deshacer.
      payments: [paid],
    });
    expect(all[0]!.payments).toEqual([]);
    expect((await fees.familyFees(sur.scope, { routeId: route.id })).map((one) => one.name)).toEqual(['Zeta']);
    expect((await fees.familyFees(sur.scope, { driverId: driver.id })).map((one) => one.name)).toEqual(['Zeta']);
    expect(await fees.familyFees(sur.scope, { driverId: admin.id })).toEqual([]);
    expect(await fees.familyFees(sur.scope, { routeId: route.id, driverId: admin.id })).toEqual([]);
    expect(await fees.familyFees(other.scope, { routeId: route.id })).toEqual([]);
  });

  it('[H-03] the attendance of a passenger: her trips in the period and the absences that touch it', async () => {
    const [sur, other] = [await company(), await company()];
    const driver = await person();
    const n = ++sequence;
    const vehicle = await client.vehicle.create({ data: { companyId: sur.id, licensePlate: `ASI${n}`, seats: 20 } });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: `Escuela ${n}`,
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const [tomas, ana] = [await sur.passenger(), await sur.passenger()];
    let trips = 0;
    const trip = async (date: string, startedAt: string, riders: [bigint, 'BOARDED' | 'NO_SHOW' | 'NOT_RIDING'][]) => {
      const row = await client.trip.create({
        data: {
          companyId: sur.id,
          routeId: route.id,
          date: new Date(date),
          direction: 'RETURN',
          status: 'FINISHED',
          driverId: driver.id,
          vehicleId: vehicle.id,
          clientId: `20000000-0000-0000-${String(n).padStart(4, '0')}-${String(++trips).padStart(12, '0')}`,
          startedAt: new Date(startedAt),
        },
      });
      const stop = await client.tripStop.create({
        data: { tripId: row.id, sortOrder: 1, type: 'ADDRESS', name: 'Casa', lat: '-34.9', lng: '-56.1' },
      });
      for (const [passengerId, status] of riders) {
        await client.tripPassenger.create({
          data: { tripId: row.id, passengerId, homeStopId: stop.id, destinationStopId: stop.id, status },
        });
      }
      return row.id;
    };
    const late = await trip('2026-12-12', '2026-12-12T20:00:00Z', [[tomas.id, 'NO_SHOW']]);
    const early = await trip('2026-12-12', '2026-12-12T11:00:00Z', [[tomas.id, 'BOARDED']]);
    const first = await trip('2026-12-10', '2026-12-10T11:00:00Z', [
      [tomas.id, 'NOT_RIDING'],
      [ana.id, 'BOARDED'],
    ]);
    await trip('2026-12-09', '2026-12-09T11:00:00Z', [[tomas.id, 'BOARDED']]);
    await trip('2026-12-13', '2026-12-13T11:00:00Z', [[tomas.id, 'BOARDED']]);
    await trip('2026-12-11', '2026-12-11T11:00:00Z', [[ana.id, 'NO_SHOW']]);

    const rows = await repositories.trips.attendanceOf(sur.scope, tomas.id, '2026-12-10', '2026-12-12');
    expect(rows).toEqual([
      {
        id: first,
        route: { id: route.id, name: `Escuela ${n}` },
        date: '2026-12-10',
        direction: 'RETURN',
        status: 'FINISHED',
        startedAt: new Date('2026-12-10T11:00:00Z'),
        passengerStatus: 'NOT_RIDING',
      },
      expect.objectContaining({ id: early, date: '2026-12-12', passengerStatus: 'BOARDED' }),
      expect.objectContaining({ id: late, date: '2026-12-12', passengerStatus: 'NO_SHOW' }),
    ]);
    expect(await repositories.trips.attendanceOf(other.scope, tomas.id, '2026-12-01', '2026-12-31')).toEqual([]);

    const { absences } = repositories;
    const data = { passengerId: tomas.id, source: 'FAMILY' as const, createdBy: driver.id, createdAt: now };
    const range = (startDate: string, endDate: string) =>
      absences.create(sur.scope, { ...data, startDate, endDate, direction: 'BOTH' });
    const before = await range('2026-12-01', '2026-12-09');
    const touches = await range('2026-12-08', '2026-12-10');
    const inside = await range('2026-12-11', '2026-12-11');
    const lastDay = await range('2026-12-12', '2026-12-20');
    await range('2026-12-13', '2026-12-14');
    const canceled = await range('2026-12-11', '2026-12-11');
    await absences.cancel(sur.scope, canceled.id, now);
    const between = async (scope = sur.scope) =>
      (await absences.listBetween(scope, tomas.id, '2026-12-10', '2026-12-12')).map((one) => one.id);
    expect(await between()).toEqual([touches.id, inside.id, lastDay.id]);
    expect(await between(other.scope)).toEqual([]);
    expect(before.endDate).toBe('2026-12-09');
  });

  it('[E-05] [R-09] knows if a weekly plan or a change by date uses it, and replaces the plan whole', async () => {
    const [sur, other] = [await company(), await company()];
    const user = await person();
    const { addresses, weeklyPlans } = repositories;
    const data = { shortName: 'Casa', ...place, status: 'ACCEPTED' as const, createdBy: user.id };
    const [home, granny] = [
      await addresses.create(sur.scope, sur.family.id, data, now),
      await addresses.create(sur.scope, sur.family.id, { ...data, shortName: 'Abuela' }, now),
    ];
    const tomas = await sur.passenger();
    const day = (weekday: number, direction: 'OUTBOUND' | 'RETURN', addressId: bigint) => ({
      weekday,
      direction,
      addressId,
      destinationId: sur.destination.id,
    });
    const plan = [day(2, 'OUTBOUND', home.id), day(1, 'RETURN', home.id), day(1, 'OUTBOUND', home.id)];
    await weeklyPlans.replace(sur.scope, tomas.id, plan);
    const destination = { id: sur.destination.id, name: 'Colegio' };
    const address = { id: home.id, shortName: 'Casa' };
    expect(await weeklyPlans.list(sur.scope, tomas.id)).toEqual([
      { weekday: 1, direction: 'OUTBOUND', address, destination },
      { weekday: 1, direction: 'RETURN', address, destination },
      { weekday: 2, direction: 'OUTBOUND', address, destination },
    ]);
    expect(await weeklyPlans.list(other.scope, tomas.id)).toEqual([]);
    await expect(weeklyPlans.replace(other.scope, tomas.id, plan)).rejects.toMatchObject({ code: 'P2025' });

    const inUse = (id: bigint, today = '2026-12-16') => addresses.isInUse(sur.scope, id, today);
    expect([await inUse(home.id), await inUse(granny.id)]).toEqual([true, false]);
    await weeklyPlans.replace(sur.scope, tomas.id, [day(3, 'RETURN', granny.id)]);
    expect([await inUse(home.id), await inUse(granny.id)]).toEqual([false, true]);

    const byDate = await client.addressByDate.create({
      data: {
        passengerId: tomas.id,
        date: new Date('2026-12-16'),
        direction: 'RETURN',
        addressId: home.id,
        createdBy: user.id,
      },
    });
    expect([await inUse(home.id), await inUse(home.id, '2026-12-17')]).toEqual([true, false]);
    await client.addressByDate.update({ where: { id: byDate.id }, data: { canceledAt: now } });
    expect(await inUse(home.id)).toBe(false);
  });
});

describe('company overviews (P-03)', () => {
  it('[P-03] each company with its active passengers, active drivers and oldest unpaid due day', async () => {
    const { companies } = repositories;
    const [sur, norte] = [await company(), await company('SUSPENDED')];
    await sur.passenger();
    await sur.passenger({ firstName: 'Ana' });
    await sur.passenger({ status: 'INACTIVE' });
    await sur.passenger({ status: 'WAITING_FOR_FAMILY' });
    await client.passenger.updateMany({
      where: { companyId: sur.id, status: { not: 'WAITING_FOR_FAMILY' } },
      data: { activatedAt: new Date() },
    });
    const [driver, gone, off, admin] = [
      await person(),
      await person({ status: 'DELETED' }),
      await person(),
      await person(),
    ];
    await sur.member(driver.id, 'DRIVER');
    await sur.member(gone.id, 'DRIVER');
    await sur.member(off.id, 'DRIVER', 'INACTIVE');
    await sur.member(admin.id, 'ADMIN');
    // Una franja solo para estos períodos, fuera de las fechas de los otros tests.
    const tier = await client.priceTier.create({
      data: {
        minPassengers: 0,
        maxPassengers: 0,
        priceUsd: '1.00',
        validFrom: new Date('2150-01-01'),
        validTo: new Date('2150-01-01'),
      },
    });
    const period = (companyId: bigint, dueOn: string, status: 'IN_PROGRESS' | 'UNPAID' | 'PAID') =>
      client.membershipPeriod.create({
        data: {
          companyId,
          startsOn: new Date(dueOn),
          endsOn: new Date(dueOn),
          dueOn: new Date(dueOn),
          priceTierId: tier.id,
          peakPassengers: 1,
          amountUsd: '1.00',
          status,
        },
      });
    await period(sur.id, '2026-10-16', 'PAID');
    await period(sur.id, '2026-12-16', 'IN_PROGRESS');
    await period(sur.id, '2026-11-16', 'UNPAID');
    await period(norte.id, '2026-12-16', 'PAID');

    const [found] = await companies.overviews({ id: sur.id });
    expect(found).toEqual({
      company: expect.objectContaining({ id: sur.id, name: sur.name, status: 'ACTIVE' }),
      activePassengers: 2,
      drivers: 1,
      oldestUnpaidDueOn: '2026-11-16',
      suspensionReason: null,
    });
    expect(await companies.overviews({ id: norte.id })).toEqual([
      expect.objectContaining({ activePassengers: 0, drivers: 0, oldestUnpaidDueOn: null }),
    ]);
    const suspended = await companies.overviews({ status: 'SUSPENDED' });
    expect(suspended.map((one) => one.company.status)).toEqual(suspended.map(() => 'SUSPENDED'));
    expect(suspended.map((one) => one.company.id)).toContain(norte.id);
    expect(await companies.overviews({ id: 999_999_999n })).toEqual([]);
  });
});

describe('price tier repository (P-05, RN-11)', () => {
  // Las franjas son de toda la plataforma: estas usan 0 pasajeros desde el año 2200.
  it('[RN-11] creates only tiers that cross no other, and closes each one once', async () => {
    const { priceTiers } = repositories;
    // Las de una corrida anterior contra la misma base, y un hueco libre: las franjas abiertas de los
    // otros tests (cubren cualquier fecha futura) terminan en 2199. Los archivos corren de a uno.
    await client.priceTier.deleteMany({ where: { minPassengers: 0, validFrom: { gte: new Date('2200-01-01') } } });
    await client.priceTier.updateMany({ where: { validTo: null }, data: { validTo: new Date('2199-12-31') } });
    const zero = { minPassengers: 0, maxPassengers: 0, priceUsd: '0.00' };
    const first = await priceTiers.create({ ...zero, validFrom: '2200-01-01' });
    expect(first).toEqual({ ...zero, id: (first as { id: bigint }).id, validFrom: '2200-01-01', validTo: null });
    const id = (first as { id: bigint }).id;
    expect(await priceTiers.create({ ...zero, validFrom: '2200-06-01' })).toBe('OVERLAP');
    // A la vez, entra una sola.
    const both = await Promise.all([
      priceTiers.create({ ...zero, validFrom: '2201-01-01' }),
      priceTiers.create({ ...zero, validFrom: '2201-01-01' }),
    ]);
    expect(both.filter((one) => one === 'OVERLAP')).toHaveLength(2);

    expect(await priceTiers.close(id, '2200-12-31')).toEqual({
      ...zero,
      id,
      validFrom: '2200-01-01',
      validTo: '2200-12-31',
    });
    expect(await priceTiers.close(id, '2201-12-31')).toBe('CLOSED');
    expect(await priceTiers.create({ ...zero, validFrom: '2200-12-31' })).toBe('OVERLAP');
    const created = await Promise.all([
      priceTiers.create({ ...zero, priceUsd: '1.50', validFrom: '2201-01-01' }),
      priceTiers.create({ ...zero, priceUsd: '2.50', validFrom: '2201-02-01' }),
    ]);
    expect(created.filter((one) => one === 'OVERLAP')).toHaveLength(1);
    const next = created.find((one) => one !== 'OVERLAP') as { id: bigint };
    await priceTiers.close(next.id, '2201-12-31');

    expect(await priceTiers.findById(id)).toMatchObject({ validTo: '2200-12-31' });
    expect(await priceTiers.findById(999_999_999n)).toBeNull();
    const ours = (await priceTiers.list()).filter((one) => one.minPassengers === 0 && one.validFrom >= '2200');
    expect(ours.map((one) => one.id)).toEqual([next.id, id]);
  });
});

describe('quick messages (N-12)', () => {
  it('[N-12] the general ones from the migration first, then the company ones in order; only its own change', async () => {
    const { quickMessages } = repositories;
    const [sur, norte] = [await company(), await company()];
    const scope = { companyId: sur.id };
    const general = ['Vamos con 10 minutos de demora', 'Hay mucho tránsito', 'Ya estamos llegando'];
    const texts = async (where = scope) => (await quickMessages.list(where)).map((one) => one.text);
    expect(await texts()).toEqual(general);

    const first = await quickMessages.create(scope, 'Hoy salimos antes');
    const second = await quickMessages.create(scope, 'Se rompió el micro');
    expect(second).toEqual({ id: second.id, companyId: sur.id, text: 'Se rompió el micro', sortOrder: 2 });
    expect((await quickMessages.create({ companyId: norte.id }, 'Hola')).sortOrder).toBe(1);
    expect(await texts()).toEqual([...general, 'Hoy salimos antes', 'Se rompió el micro']);

    expect(await quickMessages.update(scope, second.id, { sortOrder: 1 })).toEqual({ ...second, sortOrder: 1 });
    // A igual lugar, la más vieja primero.
    expect(await texts()).toEqual([...general, 'Hoy salimos antes', 'Se rompió el micro']);
    await quickMessages.update(scope, first.id, { sortOrder: 3 });
    expect(await texts()).toEqual([...general, 'Se rompió el micro', 'Hoy salimos antes']);

    const generalId = (await quickMessages.list(scope))[0]!.id;
    expect(await quickMessages.find(scope, generalId)).toBeNull();
    expect(await quickMessages.find({ companyId: norte.id }, first.id)).toBeNull();
    expect(await quickMessages.find(scope, first.id)).toEqual({ ...first, sortOrder: 3 });

    await quickMessages.deactivate({ companyId: norte.id }, first.id);
    await quickMessages.deactivate(scope, generalId);
    expect(await texts()).toEqual([...general, 'Se rompió el micro', 'Hoy salimos antes']);
    await quickMessages.deactivate(scope, first.id);
    expect(await texts()).toEqual([...general, 'Se rompió el micro']);
    expect(await quickMessages.find(scope, first.id)).toBeNull();
    expect((await client.quickMessage.findUnique({ where: { id: first.id } }))!.active).toBe(false);
  });
});

describe('device and notification preference repositories (A-12, F-13)', () => {
  const sessionOf = async (userId: bigint) => {
    const tokenFamily = crypto.randomUUID();
    await client.session.create({
      data: { userId, tokenFamily, tokenHash: crypto.randomUUID().padEnd(64, '0'), expiresAt: new Date('2027-01-01') },
    });
    return tokenFamily;
  };
  const deviceOf = (pushToken: string) => client.device.findUnique({ where: { pushToken } });

  it('[A-12] registers a token for a session, moves it to another account and replaces the old one', async () => {
    const { devices, sessions } = repositories;
    const [ana, beto] = [await person(), await person()];
    const [anaSession, betoSession] = [await sessionOf(ana.id), await sessionOf(beto.id)];
    const now = new Date('2026-12-16T12:00:00.000Z');
    const token = `ExponentPushToken[${crypto.randomUUID()}]`;
    await devices.register(ana.id, anaSession, { pushToken: token, platform: 'ANDROID' }, now);
    const first = (await deviceOf(token))!;
    expect(first).toMatchObject({ userId: ana.id, platform: 'ANDROID', lastUsedAt: now });
    expect((await client.session.findFirst({ where: { tokenFamily: anaSession } }))!.deviceId).toBe(first.id);

    // Otra cuenta en el mismo celular se lo lleva; cerrar la sesión de la primera no lo borra.
    const later = new Date('2026-12-16T13:00:00.000Z');
    await devices.register(beto.id, betoSession, { pushToken: token, platform: 'IOS' }, later);
    expect(await deviceOf(token)).toMatchObject({ id: first.id, userId: beto.id, platform: 'IOS', lastUsedAt: later });
    await sessions.revokeFamily(ana.id, anaSession, later);
    expect(await deviceOf(token)).not.toBeNull();

    // Un token nuevo para la misma sesión reemplaza al viejo.
    const fresh = `${token}-nuevo`;
    await devices.register(beto.id, betoSession, { pushToken: fresh, platform: 'IOS' }, later);
    expect(await deviceOf(token)).toBeNull();
    expect((await client.session.findFirst({ where: { tokenFamily: betoSession } }))!.deviceId).toBe(
      (await deviceOf(fresh))!.id,
    );

    await devices.remove(ana.id, fresh);
    expect(await deviceOf(fresh)).not.toBeNull();
    await devices.remove(beto.id, fresh);
    expect(await deviceOf(fresh)).toBeNull();
  });

  it('[F-13] saves the «arriving» minutes and each type on or off, per person', async () => {
    const { notificationPreferences } = repositories;
    const [ana, beto] = [await person(), await person()];
    expect(await notificationPreferences.find(ana.id)).toEqual({ arrivingNoticeMinutes: 5, disabled: [] });
    await notificationPreferences.save(ana.id, { arrivingNoticeMinutes: 12, types: { FEE: false, BOARDED: false } });
    const saved = await notificationPreferences.find(ana.id);
    expect({ ...saved, disabled: [...saved.disabled].sort() }).toEqual({
      arrivingNoticeMinutes: 12,
      disabled: ['BOARDED', 'FEE'],
    });
    await notificationPreferences.save(ana.id, { types: { FEE: true } });
    expect(await notificationPreferences.find(ana.id)).toEqual({ arrivingNoticeMinutes: 12, disabled: ['BOARDED'] });
    expect(await notificationPreferences.find(beto.id)).toEqual({ arrivingNoticeMinutes: 5, disabled: [] });
  });
});

describe('notification repository (F-12, N-09, N-14, RN-53)', () => {
  const notice = (userId: bigint, title: string, createdAt: Date) => ({
    userId,
    type: 'BOARDED' as const,
    title,
    body: 'Subió al micro.',
    passengerId: null,
    tripId: null,
    messageId: null,
    data: title === 'Uno' ? { screen: 'trip' } : null,
    createdAt,
  });

  it('[F-12] keeps the inbox of each person in the company, newest first, and marks it read', async () => {
    const { notifications } = repositories;
    const [ana, beto] = [await person(), await person()];
    const [mine, other] = [await company(), await company()];
    const scope = { companyId: mine.id };
    const at = (minute: number) => new Date(`2026-12-16T12:0${minute}:00.000Z`);
    const created = await notifications.create(scope, [notice(ana.id, 'Uno', at(1)), notice(ana.id, 'Dos', at(2))]);
    expect(created.map(({ id: _id, ...row }) => row)).toEqual([
      { ...notice(ana.id, 'Uno', at(1)), readAt: null, withdrawnAt: null },
      { ...notice(ana.id, 'Dos', at(2)), readAt: null, withdrawnAt: null },
    ]);
    await notifications.create(scope, [notice(beto.id, 'De Beto', at(3))]);
    const [foreign] = await notifications.create({ companyId: other.id }, [notice(ana.id, 'Otra', at(4))]);

    const titles = async (page: { before?: bigint; limit: number }) =>
      (await notifications.list(scope, ana.id, page)).map((one) => one.title);
    expect(await titles({ limit: 10 })).toEqual(['Dos', 'Uno']);
    expect(await titles({ limit: 1 })).toEqual(['Dos']);
    expect(await titles({ before: created[1]!.id, limit: 10 })).toEqual(['Uno']);

    await client.notification.update({ where: { id: created[0]!.id }, data: { withdrawnAt: at(5) } });
    expect(await notifications.unreadCount(scope, ana.id)).toBe(1);
    expect(await notifications.markRead(scope, ana.id, foreign!.id, at(6))).toBe(false);
    expect(await notifications.markRead(scope, beto.id, created[1]!.id, at(6))).toBe(false);
    expect(await notifications.markRead(scope, ana.id, created[1]!.id, at(6))).toBe(true);
    expect(await notifications.markRead(scope, ana.id, created[1]!.id, at(7))).toBe(true);
    expect((await notifications.list(scope, ana.id, { limit: 1 }))[0]!.readAt).toEqual(at(6));
    expect(await notifications.unreadCount(scope, ana.id)).toBe(0);

    await notifications.markAllRead(scope, ana.id, at(8));
    const readAt = async (id: bigint) => (await client.notification.findUnique({ where: { id } }))!.readAt;
    expect(await readAt(created[0]!.id)).toEqual(at(8));
    expect(await readAt(foreign!.id)).toBeNull();
    expect(await notifications.unreadCount(scope, beto.id)).toBe(1);
  });

  it('[N-14] [RN-53] the phones to push to, each try, the gone ones and who turned a type off', async () => {
    const { notifications, devices, notificationPreferences } = repositories;
    const [ana, beto] = [await person(), await person()];
    const scope = { companyId: (await company()).id };
    const now = new Date('2026-12-16T12:00:00.000Z');
    const [tokenA, tokenB] = [crypto.randomUUID(), crypto.randomUUID()];
    await devices.register(ana.id, crypto.randomUUID(), { pushToken: tokenA, platform: 'ANDROID' }, now);
    await devices.register(beto.id, crypto.randomUUID(), { pushToken: tokenB, platform: 'IOS' }, now);
    const phones = await devices.listForUsers([ana.id, beto.id]);
    expect(phones.map(({ userId, pushToken }) => [userId, pushToken])).toEqual([
      [ana.id, tokenA],
      [beto.id, tokenB],
    ]);

    const [sent] = await notifications.create(scope, [notice(ana.id, 'Dos', now)]);
    await notifications.recordDeliveries([
      { notificationId: sent!.id, deviceId: phones[0]!.id, status: 'ACCEPTED', error: '', createdAt: now },
      {
        notificationId: sent!.id,
        deviceId: phones[1]!.id,
        status: 'FAILED',
        error: 'DeviceNotRegistered',
        createdAt: now,
      },
    ]);
    const tries = await client.pushDelivery.findMany({ where: { notificationId: sent!.id }, orderBy: { id: 'asc' } });
    expect(tries.map(({ deviceId, status, error }) => [deviceId, status, error])).toEqual([
      [phones[0]!.id, 'ACCEPTED', ''],
      [phones[1]!.id, 'FAILED', 'DeviceNotRegistered'],
    ]);

    await devices.removeByIds([phones[1]!.id]);
    expect((await devices.listForUsers([ana.id, beto.id])).map((one) => one.pushToken)).toEqual([tokenA]);

    await notificationPreferences.save(beto.id, { types: { BOARDED: false, FEE: true } });
    expect(await notificationPreferences.disabledFor([ana.id, beto.id], 'BOARDED')).toEqual([beto.id]);
    expect(await notificationPreferences.disabledFor([ana.id, beto.id], 'FEE')).toEqual([]);
  });
});

describe('notification withdrawal (N-16)', () => {
  it('[N-16] withdraws the notices of those types about a passenger in a trip, and only those', async () => {
    const { notifications } = repositories;
    const n = ++sequence;
    const [ana, driver] = [await person(), await person()];
    const sur = await company();
    const vehicle = await client.vehicle.create({ data: { companyId: sur.id, licensePlate: `SBN${n}`, seats: 20 } });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: `Ida ${n}`,
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const trip = await client.trip.create({
      data: {
        companyId: sur.id,
        routeId: route.id,
        date: new Date('2026-12-16'),
        direction: 'OUTBOUND',
        status: 'IN_PROGRESS',
        driverId: driver.id,
        vehicleId: vehicle.id,
        clientId: `20000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
        startedAt: new Date('2026-12-16T12:00:00Z'),
      },
    });
    const [tomas, sol] = [await sur.passenger(), await sur.passenger()];
    const scope = { companyId: sur.id };
    const createdAt = new Date('2026-12-16T12:00:00Z');
    const about = (type: 'BOARDED' | 'DEPARTED' | 'CORRECTION', passengerId: bigint) => ({
      userId: ana.id,
      type,
      title: type,
      body: '-',
      passengerId,
      tripId: trip.id,
      messageId: null,
      data: null,
      createdAt,
    });
    const rows = await notifications.create(scope, [
      about('BOARDED', tomas.id),
      about('DEPARTED', tomas.id),
      about('CORRECTION', tomas.id),
      about('BOARDED', sol.id),
    ]);
    const now = new Date('2026-12-16T12:05:00Z');
    const types = ['BOARDED' as const, 'CORRECTION' as const];
    expect(
      await notifications.withdraw(
        { companyId: (await company()).id },
        { tripId: trip.id, passengerId: tomas.id, types },
        now,
      ),
    ).toEqual([]);
    // Devuelve los que retiró, para avisar en vivo a cada persona.
    expect(await notifications.withdraw(scope, { tripId: trip.id, passengerId: tomas.id, types }, now)).toEqual([
      { id: rows[0]!.id, userId: ana.id },
      { id: rows[2]!.id, userId: ana.id },
    ]);
    expect(
      await notifications.withdraw(
        scope,
        { tripId: trip.id, passengerId: tomas.id, types },
        new Date('2026-12-16T12:09:00Z'),
      ),
    ).toEqual([]);
    const withdrawnAt = async () =>
      (
        await client.notification.findMany({
          where: { id: { in: rows.map((row) => row.id) } },
          orderBy: { id: 'asc' },
        })
      ).map((row) => row.withdrawnAt);
    expect(await withdrawnAt()).toEqual([now, null, now, null]);
  });
});

describe('arriving notices storage (N-02, RN-51)', () => {
  it('[N-02] who already got it in a trip, each person minutes, and the first time it went out', async () => {
    const { notifications, notificationPreferences, trips } = repositories;
    const n = ++sequence;
    const [ana, beto, driver] = [await person(), await person(), await person()];
    const sur = await company();
    const scope = { companyId: sur.id };
    const vehicle = await client.vehicle.create({ data: { companyId: sur.id, licensePlate: `SBL${n}`, seats: 20 } });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: `Ida ${n}`,
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const trip = await client.trip.create({
      data: {
        companyId: sur.id,
        routeId: route.id,
        date: new Date('2026-12-16'),
        direction: 'OUTBOUND',
        status: 'IN_PROGRESS',
        driverId: driver.id,
        vehicleId: vehicle.id,
        clientId: `30000000-0000-0000-0000-${String(n).padStart(12, '0')}`,
        startedAt: new Date('2026-12-16T12:00:00Z'),
      },
    });
    const stop = await client.tripStop.create({
      data: { tripId: trip.id, sortOrder: 1, type: 'ADDRESS', name: 'Casa', lat: '-34.9', lng: '-56.1' },
    });
    const tomas = await sur.passenger();
    const onTrip = await client.tripPassenger.create({
      data: { tripId: trip.id, passengerId: tomas.id, homeStopId: stop.id, destinationStopId: stop.id },
    });
    const createdAt = new Date('2026-12-16T12:00:00Z');
    const notice = (userId: bigint, type: 'ARRIVING' | 'BOARDED') => ({
      userId,
      type,
      title: '-',
      body: '-',
      passengerId: tomas.id,
      tripId: trip.id,
      messageId: null,
      data: null,
      createdAt,
    });
    await notifications.create(scope, [notice(ana.id, 'ARRIVING'), notice(beto.id, 'BOARDED')]);
    expect(await notifications.sentTo(scope, trip.id, 'ARRIVING')).toEqual([{ userId: ana.id, passengerId: tomas.id }]);
    expect(await notifications.sentTo({ companyId: (await company()).id }, trip.id, 'ARRIVING')).toEqual([]);

    await notificationPreferences.save(beto.id, { arrivingNoticeMinutes: 12, types: {} });
    expect(await notificationPreferences.arrivingMinutes([ana.id, beto.id])).toEqual(
      new Map([
        [ana.id, 5],
        [beto.id, 12],
      ]),
    );

    const first = new Date('2026-12-16T12:05:00Z');
    await trips.markArriving({ companyId: (await company()).id }, trip.id, [onTrip.id], first);
    const notifiedAt = async () =>
      (await client.tripPassenger.findUnique({ where: { id: onTrip.id } }))!.arrivingNotifiedAt;
    expect(await notifiedAt()).toBeNull();
    await trips.markArriving(scope, trip.id, [onTrip.id], first);
    await trips.markArriving(scope, trip.id, [onTrip.id], new Date('2026-12-16T12:09:00Z'));
    expect(await notifiedAt()).toEqual(first);
  });
});

describe('message repository (N-10, N-11, N-17, N-19, F-18)', () => {
  it('[N-10] [N-11] [N-17] who gets it: the active families of the active children, by route, destination or child', async () => {
    const { messages } = repositories;
    const sur = await company();
    const [admin, mom, grandma, dad, clubMom, gone, oldAdmin] = [
      await person(),
      await person(),
      await person(),
      await person(),
      await person(),
      await person({ status: 'DELETED' }),
      await person(),
    ];
    await sur.member(admin.id, 'ADMIN');
    await sur.member(oldAdmin.id, 'ADMIN', 'INACTIVE');
    await sur.member(gone.id, 'ADMIN');
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: 'Ida',
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const club = await client.destination.create({
      data: { companyId: sur.id, name: 'Club', addressLine: 'Calle 2', lat: '-34.9', lng: '-56.1' },
    });
    const [ana, leo, sol, left] = [
      await sur.passenger({ firstName: 'Ana' }),
      await sur.passenger({ firstName: 'Leo' }),
      await sur.passenger({ firstName: 'Sol' }),
      await sur.passenger({ status: 'INACTIVE' }),
    ];
    await client.passenger.update({ where: { id: sol.id }, data: { destinationId: club.id } });
    const link = (
      userId: bigint,
      passengerId: bigint,
      type: 'GUARDIAN' | 'AUTHORIZED',
      deactivatedAt: Date | null = null,
    ) => client.familyMember.create({ data: { userId, passengerId, type, invitedBy: admin.id, deactivatedAt } });
    await link(mom.id, ana.id, 'GUARDIAN');
    await link(grandma.id, ana.id, 'AUTHORIZED');
    await link(dad.id, leo.id, 'GUARDIAN');
    await link(gone.id, leo.id, 'GUARDIAN');
    await link(admin.id, leo.id, 'AUTHORIZED', new Date());
    await link(clubMom.id, sol.id, 'GUARDIAN');
    await link(clubMom.id, left.id, 'GUARDIAN');
    const assign = (passengerId: bigint, data: object = {}) =>
      client.routeAssignment.create({ data: { routeId: route.id, passengerId, createdBy: admin.id, ...data } });
    await assign(ana.id, { startDate: new Date('2026-12-16'), endDate: new Date('2026-12-16') });
    await assign(leo.id, { endDate: new Date('2026-12-15') });
    await assign(sol.id, { startDate: new Date('2026-12-17') });
    await assign(left.id);
    const address = await client.address.create({
      data: {
        familyId: sur.family.id,
        shortName: 'Casa',
        createdBy: admin.id,
        addressLine: 'Calle 1',
        lat: '-34.9',
        lng: '-56.1',
      },
    });
    await client.weeklyPlan.create({
      data: { passengerId: leo.id, weekday: 3, direction: 'RETURN', addressId: address.id, destinationId: club.id },
    });

    const today = '2026-12-16';
    expect(await messages.families(sur.scope, {}, today)).toEqual([mom.id, grandma.id, dad.id, clubMom.id]);
    expect(await messages.families(sur.scope, { routeId: route.id }, today)).toEqual([mom.id, grandma.id]);
    expect(await messages.families(sur.scope, { routeId: route.id }, '2026-12-15')).toEqual([dad.id]);
    expect(await messages.families(sur.scope, { routeId: route.id }, '2026-12-17')).toEqual([clubMom.id]);
    expect(await messages.families(sur.scope, { destinationId: club.id }, today)).toEqual([dad.id, clubMom.id]);
    expect(await messages.families(sur.scope, { passengerId: ana.id, guardiansOnly: true }, today)).toEqual([mom.id]);
    expect(await messages.families(sur.scope, { passengerId: ana.id }, today)).toEqual([mom.id, grandma.id]);
    expect(await messages.families((await company()).scope, {}, today)).toEqual([]);
    expect(await messages.admins(sur.scope)).toEqual([admin.id]);
  });

  it('[N-19] saves who got it, lists the ones sent or received, the replies, and when each one read it', async () => {
    const { messages } = repositories;
    const sur = await company();
    const [admin, mom, dad, stranger] = [await person(), await person(), await person(), await person()];
    const at = (minute: number) => new Date(`2026-12-16T12:0${minute}:00Z`);
    const base = {
      scope: 'ALL' as const,
      routeId: null,
      destinationId: null,
      passengerId: null,
      replyToId: null,
    };
    const first = await messages.create(sur.scope, {
      ...base,
      authorId: admin.id,
      text: 'Hola',
      recipientIds: [dad.id, mom.id],
      createdAt: at(1),
    });
    const who = (one: { id: bigint; firstName: string; lastName: string }) => ({
      id: one.id,
      firstName: one.firstName,
      lastName: one.lastName,
    });
    expect(first).toEqual({
      ...base,
      id: first.id,
      text: 'Hola',
      createdAt: at(1),
      author: who(admin),
      recipients: [mom, dad].sort((a, b) => Number(a.id - b.id)).map((one) => ({ user: who(one), readAt: null })),
    });
    const reply = await messages.create(sur.scope, {
      ...base,
      replyToId: first.id,
      authorId: mom.id,
      text: 'Gracias',
      recipientIds: [admin.id],
      createdAt: at(2),
    });
    const other = await company();
    await messages.create(other.scope, {
      ...base,
      authorId: stranger.id,
      text: 'Otra',
      recipientIds: [mom.id],
      createdAt: at(3),
    });

    const ids = async (userId: bigint, page: { before?: bigint; limit: number } = { limit: 10 }) =>
      (await messages.list(sur.scope, userId, page)).map((one) => one.id);
    expect(await ids(mom.id)).toEqual([reply.id, first.id]);
    expect(await ids(admin.id)).toEqual([reply.id, first.id]);
    expect(await ids(dad.id)).toEqual([first.id]);
    expect(await ids(mom.id, { limit: 1 })).toEqual([reply.id]);
    expect(await ids(mom.id, { before: reply.id, limit: 10 })).toEqual([first.id]);
    expect(await ids(stranger.id)).toEqual([]);

    expect(await messages.replies(sur.scope, first.id)).toEqual([
      expect.objectContaining({ id: reply.id, text: 'Gracias' }),
    ]);
    expect(await messages.replies(other.scope, first.id)).toEqual([]);
    expect(await messages.find(other.scope, first.id)).toBeNull();

    expect(await messages.markRead(other.scope, first.id, dad.id, at(4))).toBe(false);
    expect(await messages.markRead(sur.scope, first.id, admin.id, at(4))).toBe(false);
    expect(await messages.markRead(sur.scope, first.id, dad.id, at(4))).toBe(true);
    expect(await messages.markRead(sur.scope, first.id, dad.id, at(5))).toBe(true);
    const read = (await messages.find(sur.scope, first.id))!.recipients.map((one) => [one.user.id, one.readAt]);
    expect(read).toEqual(
      [
        [mom.id, null],
        [dad.id, at(4)],
      ].sort((a, b) => Number((a[0] as bigint) - (b[0] as bigint))),
    );
  });
});

describe('delayed trips storage (N-07, RN-52)', () => {
  it('[N-07] the active routes of companies in trial or active, with their time zone', async () => {
    const route = (companyId: bigint, status: 'DRAFT' | 'ACTIVE' | 'INACTIVE', weekdays = 31) =>
      client.route.create({
        data: {
          companyId,
          name: `Ida ${++sequence}`,
          direction: 'OUTBOUND',
          weekdays,
          departureTime: new Date('1970-01-01T08:40:00Z'),
          status,
        },
      });
    const [active, trial, suspended, closed] = [
      await company(),
      await company('TRIAL'),
      await company('SUSPENDED'),
      await company('INACTIVE'),
    ];
    await client.company.update({ where: { id: trial.id }, data: { timeZone: 'America/Mexico_City' } });
    const ours = [
      await route(active.id, 'ACTIVE', 5),
      await route(trial.id, 'ACTIVE'),
      await route(active.id, 'DRAFT'),
      await route(active.id, 'INACTIVE'),
      await route(suspended.id, 'ACTIVE'),
      await route(closed.id, 'ACTIVE'),
    ].map((one) => one.id);
    const found = (await repositories.routes.activeDepartures()).filter((one) => ours.includes(one.id));
    expect(found).toEqual([
      { id: ours[0], companyId: active.id, timeZone: 'America/Montevideo', weekdays: [1, 3], departureTime: '08:40' },
      {
        id: ours[1],
        companyId: trial.id,
        timeZone: 'America/Mexico_City',
        weekdays: [1, 2, 3, 4, 5],
        departureTime: '08:40',
      },
    ]);
  });

  it('[N-07] whether a notice already went out for that route and day', async () => {
    const { notifications } = repositories;
    const [sur, norte] = [await company(), await company()];
    const ana = await person();
    const scope = { companyId: sur.id };
    const notice = (type: 'DELAYED' | 'MESSAGE', data: Record<string, string>) => ({
      userId: ana.id,
      type,
      title: '-',
      body: '-',
      passengerId: null,
      tripId: null,
      messageId: null,
      data,
      createdAt: new Date('2026-12-16T12:00:00Z'),
    });
    await notifications.create(scope, [
      notice('DELAYED', { routeId: '77', date: '2026-12-16' }),
      notice('MESSAGE', { routeId: '78', date: '2026-12-16' }),
    ]);
    expect(await notifications.sentForRoute(scope, 'DELAYED', 77n, '2026-12-16')).toBe(true);
    expect(await notifications.sentForRoute(scope, 'DELAYED', 77n, '2026-12-17')).toBe(false);
    expect(await notifications.sentForRoute(scope, 'DELAYED', 78n, '2026-12-16')).toBe(false);
    expect(await notifications.sentForRoute(scope, 'MESSAGE', 78n, '2026-12-16')).toBe(true);
    expect(await notifications.sentForRoute({ companyId: norte.id }, 'DELAYED', 77n, '2026-12-16')).toBe(false);
    // Con cualquier dato (P-15): todos tienen que coincidir.
    expect(await notifications.sentWith(scope, 'DELAYED', { routeId: '77', date: '2026-12-16' })).toBe(true);
    expect(await notifications.sentWith(scope, 'DELAYED', { routeId: '77', date: '2026-12-17' })).toBe(false);
    expect(await notifications.sentWith(scope, 'MESSAGE', { routeId: '77' })).toBe(false);
    expect(await notifications.sentWith({ companyId: norte.id }, 'DELAYED', { routeId: '77' })).toBe(false);
  });
});

describe('fee reminders storage (C-06, C-08)', () => {
  it('[C-06] the companies in trial or active with the module on, with their time zone', async () => {
    const [on, trial, off, suspended] = [
      await company(),
      await company('TRIAL'),
      await company(),
      await company('SUSPENDED'),
    ];
    for (const one of [on, trial, suspended]) {
      await client.company.update({ where: { id: one.id }, data: { feesEnabled: true } });
    }
    await client.company.update({ where: { id: trial.id }, data: { timeZone: 'America/Mexico_City' } });
    const ours = [on.id, trial.id, off.id, suspended.id];
    expect((await repositories.fees.enabledCompanies()).filter((one) => ours.includes(one.companyId))).toEqual([
      { companyId: on.id, timeZone: 'America/Montevideo' },
      { companyId: trial.id, timeZone: 'America/Mexico_City' },
    ]);
  });

  it('[C-06] who already got a notice of that type since a moment, once each', async () => {
    const { notifications } = repositories;
    const [sur, norte] = [await company(), await company()];
    const [ana, beto, caro] = [await person(), await person(), await person()];
    const scope = { companyId: sur.id };
    const notice = (userId: bigint, type: 'FEE' | 'MESSAGE', createdAt: string) => ({
      userId,
      type,
      title: '-',
      body: '-',
      passengerId: null,
      tripId: null,
      messageId: null,
      data: null,
      createdAt: new Date(createdAt),
    });
    await notifications.create(scope, [
      notice(ana.id, 'FEE', '2026-12-16T03:00:00Z'),
      notice(ana.id, 'FEE', '2026-12-16T12:00:00Z'),
      notice(beto.id, 'FEE', '2026-12-16T02:59:59Z'),
      notice(caro.id, 'MESSAGE', '2026-12-16T12:00:00Z'),
    ]);
    const since = new Date('2026-12-16T03:00:00Z');
    expect(await notifications.sentSince(scope, 'FEE', [ana.id, beto.id, caro.id], since)).toEqual([ana.id]);
    expect(await notifications.sentSince(scope, 'MESSAGE', [ana.id, caro.id], since)).toEqual([caro.id]);
    expect(await notifications.sentSince(scope, 'FEE', [beto.id], since)).toEqual([]);
    expect(await notifications.sentSince({ companyId: norte.id }, 'FEE', [ana.id], since)).toEqual([]);
  });
});

describe('terms storage (P-19, F-02, RN-72)', () => {
  it('[P-19] publishes versions, the newest of each type is the current one, and lists them with their acceptances', async () => {
    const { terms } = repositories;
    const admin = await person({ firstName: 'Admin', lastName: 'Sistema' });
    const publish = (type: 'TERMS' | 'PRIVACY' | 'CONSENT', version: string, at: string) =>
      terms.create({
        type,
        version,
        url: `https://micros.test/${type}/${version}`,
        publishedAt: new Date(at),
        publishedBy: admin.id,
      });
    const oldTerms = await publish('TERMS', '1.0', '2300-01-01T12:00:00Z');
    const newTerms = await publish('TERMS', '2.0', '2300-02-01T12:00:00Z');
    const consent = await publish('CONSENT', '1.0', '2300-01-15T12:00:00Z');
    expect(newTerms).toEqual({
      id: expect.any(BigInt),
      type: 'TERMS',
      version: '2.0',
      url: 'https://micros.test/TERMS/2.0',
      publishedAt: new Date('2300-02-01T12:00:00Z'),
    });
    expect(await terms.current()).toEqual([newTerms, consent]);
    expect(await terms.currentConsent()).toBe(consent.id);
    expect(await terms.findById(oldTerms.id)).toEqual(oldTerms);
    expect(await terms.findById(999_999_999n)).toBeNull();

    const [ana, beto] = [await person(), await person()];
    await terms.accept(ana.id, oldTerms.id, new Date('2300-01-02T12:00:00Z'));
    await terms.accept(beto.id, oldTerms.id, new Date('2300-01-03T12:00:00Z'));
    // Repetirlo no duplica ni cambia la fecha.
    await terms.accept(ana.id, oldTerms.id, new Date('2300-01-09T12:00:00Z'));
    expect(await terms.acceptedBy(ana.id, [oldTerms.id, newTerms.id, consent.id])).toEqual([oldTerms.id]);
    expect(await terms.acceptances(oldTerms.id)).toEqual([
      {
        user: { id: beto.id, firstName: beto.firstName, lastName: beto.lastName, email: beto.email },
        acceptedAt: new Date('2300-01-03T12:00:00Z'),
      },
      {
        user: { id: ana.id, firstName: ana.firstName, lastName: ana.lastName, email: ana.email },
        acceptedAt: new Date('2300-01-02T12:00:00Z'),
      },
    ]);
    const listed = (await terms.list()).filter((one) => [oldTerms.id, newTerms.id, consent.id].includes(one.id));
    const by = { id: admin.id, firstName: 'Admin', lastName: 'Sistema' };
    expect(listed).toEqual([
      { ...newTerms, publishedBy: by, acceptances: 0 },
      { ...consent, publishedBy: by, acceptances: 0 },
      { ...oldTerms, publishedBy: by, acceptances: 2 },
    ]);
  });

  it('[F-02] [D-55] who is family: an active guardian or authorized of a child that is not deactivated', async () => {
    const sur = await company();
    const [guardian, authorized, gone, ofInactive, nobody] = [
      await person(),
      await person(),
      await person(),
      await person(),
      await person(),
    ];
    const tomas = await sur.passenger();
    const inactive = await sur.passenger({ status: 'INACTIVE' });
    const link = (
      userId: bigint,
      passengerId: bigint,
      type: 'GUARDIAN' | 'AUTHORIZED',
      deactivatedAt: Date | null = null,
    ) => client.familyMember.create({ data: { userId, passengerId, type, invitedBy: userId, deactivatedAt } });
    await link(guardian.id, tomas.id, 'GUARDIAN');
    await link(authorized.id, tomas.id, 'AUTHORIZED');
    await link(gone.id, tomas.id, 'GUARDIAN', now);
    await link(ofInactive.id, inactive.id, 'GUARDIAN');
    const { terms } = repositories;
    expect(
      await Promise.all([guardian, authorized, gone, ofInactive, nobody].map((one) => terms.isFamily(one.id))),
    ).toEqual([true, true, false, false, false]);
  });
});

describe('parameters storage (P-09)', () => {
  it('[P-09] saves a value with who and when, returns the one it had, and lists them', async () => {
    const { parameters, transactions } = repositories;
    const admin = await person({ firstName: 'Admin', lastName: 'Sistema' });
    const row = (value: string, updatedAt: string) => ({
      key: 'test_parameter',
      value,
      defaultValue: '5',
      description: 'De prueba',
      updatedBy: admin.id,
      updatedAt: new Date(updatedAt),
    });
    expect(await parameters.save(row('6', '2026-12-16T12:00:00Z'))).toBeNull();
    expect(await transactions.run((tx) => parameters.save(row('7', '2026-12-17T12:00:00Z'), tx))).toBe('6');
    expect(await parameters.getValue('test_parameter')).toBe('7');
    expect((await parameters.list()).find((one) => one.key === 'test_parameter')).toEqual({
      key: 'test_parameter',
      value: '7',
      updatedAt: new Date('2026-12-17T12:00:00Z'),
      updatedBy: { id: admin.id, firstName: 'Admin', lastName: 'Sistema' },
    });
    // Si la transacción se deshace, no queda nada.
    await expect(
      transactions.run(async (tx) => {
        await parameters.save(row('8', '2026-12-18T12:00:00Z'), tx);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await parameters.getValue('test_parameter')).toBe('7');
  });
});

describe('company status storage (P-02)', () => {
  it('[P-02] locks and changes the status with its suspension, and the overview shows why', async () => {
    const { companies, transactions } = repositories;
    const sur = await company();
    expect(await transactions.run((tx) => companies.lockStatus(sur.id, tx))).toEqual({
      status: 'ACTIVE',
      suspendedAt: null,
      suspensionReason: null,
      trialEndsOn: null,
      timeZone: 'America/Montevideo',
    });
    expect(await transactions.run((tx) => companies.lockStatus(999_999_999n, tx))).toBeNull();
    const suspendedAt = new Date('2026-12-16T12:00:00Z');
    await transactions.run((tx) =>
      companies.setStatus(sur.id, { status: 'SUSPENDED', suspendedAt, suspensionReason: 'NONPAYMENT' }, tx),
    );
    expect(await transactions.run((tx) => companies.lockStatus(sur.id, tx))).toMatchObject({
      status: 'SUSPENDED',
      suspendedAt,
      suspensionReason: 'NONPAYMENT',
    });
    const [overview] = await companies.overviews({ id: sur.id });
    expect([overview!.company.status, overview!.suspensionReason]).toEqual(['SUSPENDED', 'NONPAYMENT']);
    await companies.setStatus(sur.id, { status: 'ACTIVE', suspendedAt: null, suspensionReason: null });
    expect((await companies.overviews({ id: sur.id }))[0]!.suspensionReason).toBeNull();
  });

  it('[P-02] who works in it or is family of one of its passengers, once each', async () => {
    const sur = await company();
    const [admin, driver, gone, guardian, ofInactive] = [
      await person(),
      await person(),
      await person(),
      await person(),
      await person(),
    ];
    await sur.member(admin.id, 'ADMIN');
    await sur.member(driver.id, 'DRIVER');
    await sur.member(gone.id, 'DRIVER', 'INACTIVE');
    // La administradora también es mamá: aparece una vez.
    const tomas = await sur.passenger();
    const inactive = await sur.passenger({ status: 'INACTIVE' });
    const link = (userId: bigint, passengerId: bigint) =>
      client.familyMember.create({ data: { userId, passengerId, type: 'GUARDIAN', invitedBy: userId } });
    await link(admin.id, tomas.id);
    await link(guardian.id, tomas.id);
    await link(ofInactive.id, inactive.id);
    expect(await repositories.companies.userIds(sur.id)).toEqual([admin.id, driver.id, guardian.id]);
  });

  it('[P-02] in a suspended company, whether the driver has a trip of it in progress', async () => {
    const n = ++sequence;
    const sur = await company('SUSPENDED');
    const [driving, idle] = [await person(), await person()];
    await sur.member(driving.id, 'DRIVER');
    await sur.member(idle.id, 'DRIVER');
    const vehicle = await client.vehicle.create({ data: { companyId: sur.id, licensePlate: `SBS${n}`, seats: 20 } });
    const route = await client.route.create({
      data: {
        companyId: sur.id,
        name: `Ida ${n}`,
        direction: 'OUTBOUND',
        weekdays: 31,
        departureTime: new Date('1970-01-01T07:00:00Z'),
      },
    });
    const trip = (status: 'IN_PROGRESS' | 'FINISHED', driverId: bigint, m: number) =>
      client.trip.create({
        data: {
          companyId: sur.id,
          routeId: route.id,
          date: new Date('2026-12-16'),
          direction: 'OUTBOUND',
          status,
          driverId,
          vehicleId: vehicle.id,
          clientId: `30000000-0000-0000-${String(m).padStart(4, '0')}-${String(n).padStart(12, '0')}`,
          startedAt: new Date('2026-12-16T12:00:00Z'),
        },
      });
    await trip('IN_PROGRESS', driving.id, 1);
    await trip('FINISHED', idle.id, 2);
    const { companyAccess } = repositories;
    expect(await companyAccess.accessIn(driving.id, sur.id)).toEqual({
      companyStatus: 'SUSPENDED',
      roles: ['DRIVER'],
      drivingTrip: true,
    });
    expect((await companyAccess.accessIn(idle.id, sur.id))!.drivingTrip).toBe(false);
    // Activa: no hace falta mirarlo.
    await client.company.update({ where: { id: sur.id }, data: { status: 'ACTIVE' } });
    expect((await companyAccess.accessIn(driving.id, sur.id))!.drivingTrip).toBe(false);
  });
});

describe('membership months storage (P-07, P-18)', () => {
  it('[P-07] [P-18] lists the months with company, tier and payment; pays once; and says if it owes', async () => {
    const { membership, transactions } = repositories;
    const sur = await company();
    const admin = await person({ firstName: 'Admin', lastName: 'Sistema' });
    const tier = await client.priceTier.create({
      data: { minPassengers: 0, maxPassengers: 0, priceUsd: '30', validFrom: new Date('2201-01-01') },
    });
    const period = (startsOn: string, status: 'IN_PROGRESS' | 'UNPAID' | 'PAID') =>
      client.membershipPeriod.create({
        data: {
          companyId: sur.id,
          startsOn: new Date(startsOn),
          endsOn: new Date(startsOn),
          dueOn: new Date(startsOn),
          priceTierId: tier.id,
          peakPassengers: 3,
          amountUsd: '30',
          status,
        },
      });
    const november = await period('2026-11-16', 'UNPAID');
    const december = await period('2026-12-16', 'IN_PROGRESS');
    expect(await membership.findMonth(december.id)).toMatchObject({
      id: december.id,
      company: { id: sur.id, name: sur.name },
      status: 'IN_PROGRESS',
      payment: null,
    });
    expect(await membership.findMonth(999_999_999n)).toBeNull();
    expect(await membership.owes(sur.id, '2026-11-15')).toBe(false);
    expect(await membership.owes(sur.id, '2026-11-16')).toBe(true);

    const pay = { paidOn: '2026-11-20', reference: 'Transferencia', recordedBy: admin.id };
    expect(await transactions.run((tx) => membership.recordPayment(november.id, pay, tx))).toBe(true);
    expect(await membership.recordPayment(november.id, pay)).toBe(false);
    expect(await client.membershipPayment.count({ where: { membershipPeriodId: november.id } })).toBe(1);
    expect(await membership.owes(sur.id, '2026-12-15')).toBe(false);
    expect(await membership.owes(sur.id, '2026-12-16')).toBe(true);

    const months = await membership.months({ companyId: sur.id });
    expect(months.map((one) => [one.startsOn, one.status])).toEqual([
      ['2026-12-16', 'IN_PROGRESS'],
      ['2026-11-16', 'PAID'],
    ]);
    expect(months[1]).toEqual({
      id: november.id,
      company: { id: sur.id, name: sur.name },
      startsOn: '2026-11-16',
      endsOn: '2026-11-16',
      dueOn: '2026-11-16',
      peakPassengers: 3,
      priceTier: { id: tier.id, minPassengers: 0, maxPassengers: 0 },
      amountUsd: '30.00',
      status: 'PAID',
      payment: {
        method: 'MANUAL',
        paidOn: '2026-11-20',
        reference: 'Transferencia',
        recordedBy: { id: admin.id, firstName: 'Admin', lastName: 'Sistema' },
      },
    });
    expect(await membership.findMonth(november.id)).toEqual(months[1]);
    const filtered = await membership.months({
      companyId: sur.id,
      startsFrom: '2026-12-01',
      startsTo: '2026-12-31',
      status: 'IN_PROGRESS',
    });
    expect(filtered.map((one) => one.id)).toEqual([december.id]);
    expect(await membership.months({ companyId: sur.id, status: 'UNPAID' })).toEqual([]);
  });
});

describe('membership close and dues storage (P-06, P-15, P-16)', () => {
  it('[P-06] [P-16] the billed companies, their latest month and oldest debt, closing the ended ones and when it came back', async () => {
    const { membership, transactions } = repositories;
    const [sur, fresh] = [await company(), await company()];
    const scope = { companyId: sur.id };
    const tier = await client.priceTier.create({
      data: { minPassengers: 0, maxPassengers: 0, priceUsd: '30', validFrom: new Date('2203-01-01') },
    });
    const period = (startsOn: string, endsOn: string, status: 'IN_PROGRESS' | 'UNPAID' | 'PAID') =>
      client.membershipPeriod.create({
        data: {
          companyId: sur.id,
          startsOn: new Date(startsOn),
          endsOn: new Date(endsOn),
          dueOn: new Date(startsOn),
          priceTierId: tier.id,
          peakPassengers: 3,
          amountUsd: '30.5',
          status,
        },
      });
    expect(await membership.billing(scope)).toBeNull();
    await period('2026-10-16', '2026-11-15', 'PAID');
    const november = await period('2026-11-16', '2026-12-15', 'IN_PROGRESS');
    const december = await period('2026-12-16', '2027-01-15', 'IN_PROGRESS');
    const billed = await membership.billedCompanies();
    expect(billed).toContainEqual({ id: sur.id, timeZone: 'America/Montevideo', billingDay: expect.any(Number) });
    expect(billed.map((one) => one.id)).not.toContain(fresh.id);
    expect(await membership.billing(scope)).toEqual({
      latest: {
        id: december.id,
        startsOn: '2026-12-16',
        endsOn: '2027-01-15',
        dueOn: '2026-12-16',
        amountUsd: '30.50',
        status: 'IN_PROGRESS',
      },
      oldestUnpaidDueOn: '2026-11-16',
    });

    // Termina el 15: el 15 sigue en curso; el 16, sin pagar.
    expect(await transactions.run((tx) => membership.closeEnded(scope, '2026-12-15', tx))).toBe(0);
    expect(await transactions.run((tx) => membership.closeEnded(scope, '2026-12-16', tx))).toBe(1);
    expect((await client.membershipPeriod.findUnique({ where: { id: november.id } }))!.status).toBe('UNPAID');
    expect((await client.membershipPeriod.findUnique({ where: { id: december.id } }))!.status).toBe('IN_PROGRESS');
    expect(await transactions.run((tx) => membership.closeEnded({ companyId: fresh.id }, '2027-12-16', tx))).toBe(0);

    // La última vez que pasó a activa, según el registro de cambios.
    expect(await transactions.run((tx) => membership.activeSince(scope, tx))).toBeNull();
    const entry = (at: string, status: string, entityId = sur.id) => ({
      companyId: sur.id,
      entity: 'company',
      entityId,
      action: 'UPDATE',
      after: { status },
      createdAt: new Date(at),
    });
    await client.changeLog.createMany({
      data: [
        entry('2026-12-01T10:00:00Z', 'ACTIVE'),
        entry('2026-12-05T10:00:00Z', 'ACTIVE'),
        entry('2026-12-06T10:00:00Z', 'SUSPENDED'),
        entry('2026-12-07T10:00:00Z', 'ACTIVE', fresh.id),
      ],
    });
    expect(await transactions.run((tx) => membership.activeSince(scope, tx))).toEqual(new Date('2026-12-05T10:00:00Z'));
  });
});

describe('membership tier storage (RN-10)', () => {
  it('[RN-10] locks the period in progress with the cap of its tier and raises it', async () => {
    const { membership, transactions } = repositories;
    const sur = await company();
    const small = await client.priceTier.create({
      data: {
        minPassengers: 0,
        maxPassengers: 0,
        priceUsd: '10',
        validFrom: new Date('2202-01-01'),
        validTo: new Date('2202-12-31'),
      },
    });
    const open = await client.priceTier.create({
      data: {
        minPassengers: 0,
        maxPassengers: null,
        priceUsd: '30',
        validFrom: new Date('2202-01-01'),
        validTo: new Date('2202-12-31'),
      },
    });
    expect(await membership.findLowestPriceTier('2202-01-01')).toMatchObject({ minPassengers: 0 });
    expect(await membership.findPriceTier(0, '2202-01-01')).toEqual(
      expect.objectContaining({ minPassengers: 0, priceUsd: expect.any(String) }),
    );
    const period = await client.membershipPeriod.create({
      data: {
        companyId: sur.id,
        startsOn: new Date('2202-01-01'),
        endsOn: new Date('2202-01-31'),
        dueOn: new Date('2202-01-01'),
        priceTierId: small.id,
        peakPassengers: 1,
        amountUsd: '10',
      },
    });
    const scope = { companyId: sur.id };
    await transactions.run(async (tx) => {
      expect(await membership.lockCurrentPeriod(scope, '2201-12-31', tx)).toBeNull();
      expect(await membership.lockCurrentPeriod(scope, '2202-02-01', tx)).toBeNull();
      expect(await membership.lockCurrentPeriod(scope, '2202-01-31', tx)).toEqual({
        id: period.id,
        status: 'IN_PROGRESS',
        peakPassengers: 1,
        priceTierId: small.id,
        maxPassengers: 0,
      });
      await membership.raisePeriod(period.id, { peakPassengers: 4, priceTierId: open.id, amountUsd: '30.00' }, tx);
      expect(await membership.lockCurrentPeriod(scope, '2202-01-01', tx)).toMatchObject({
        peakPassengers: 4,
        priceTierId: open.id,
        maxPassengers: null,
      });
    });
    const saved = (await client.membershipPeriod.findUnique({ where: { id: period.id } }))!;
    expect([saved.peakPassengers, saved.priceTierId, saved.amountUsd.toFixed(2)]).toEqual([4, open.id, '30.00']);
  });
});

describe('fleet storage (P-13)', () => {
  it('[P-13] lists the companies with a trip in progress, by name, or only one', async () => {
    const { trips } = repositories;
    const before = (await trips.companiesInProgress()).map((one) => one.id);
    const zeta = await company();
    await client.company.update({ where: { id: zeta.id }, data: { name: 'ZZZ Flota' } });
    const alfa = await company();
    await client.company.update({ where: { id: alfa.id }, data: { name: 'AAA Flota' } });
    const idle = await company();
    const trip = async (companyId: bigint, status: 'IN_PROGRESS' | 'FINISHED') => {
      const driver = await person();
      const vehicle = await client.vehicle.create({
        data: { companyId, licensePlate: `FLT${companyId}${status.length}`, seats: 20 },
      });
      const route = await client.route.create({
        data: {
          companyId,
          name: 'Ida flota',
          direction: 'OUTBOUND',
          weekdays: 31,
          departureTime: new Date('1970-01-01T07:00:00Z'),
        },
      });
      return client.trip.create({
        data: {
          companyId,
          routeId: route.id,
          date: new Date('2026-12-16'),
          direction: 'OUTBOUND',
          status,
          driverId: driver.id,
          vehicleId: vehicle.id,
          clientId: crypto.randomUUID(),
          startedAt: new Date('2026-12-16T11:00:00Z'),
        },
      });
    };
    await trip(zeta.id, 'IN_PROGRESS');
    await trip(alfa.id, 'IN_PROGRESS');
    await trip(idle.id, 'FINISHED');
    const found = (await trips.companiesInProgress()).filter((one) => !before.includes(one.id));
    expect(found).toEqual([
      { id: alfa.id, name: 'AAA Flota' },
      { id: zeta.id, name: 'ZZZ Flota' },
    ]);
    expect(await trips.companiesInProgress(zeta.id)).toEqual([{ id: zeta.id, name: 'ZZZ Flota' }]);
    expect(await trips.companiesInProgress(idle.id)).toEqual([]);
  });
});

describe('push deliveries storage (N-14)', () => {
  it('[N-14] lists the deliveries of every company, newest first, by status and by page', async () => {
    const { notifications, devices } = repositories;
    const ana = await person({ firstName: 'Ana', lastName: 'Push' });
    const sur = await company();
    const now = new Date('2026-12-16T12:00:00.000Z');
    await devices.register(ana.id, crypto.randomUUID(), { pushToken: crypto.randomUUID(), platform: 'IOS' }, now);
    const [phone] = await devices.listForUsers([ana.id]);
    const [sent] = await notifications.create({ companyId: sur.id }, [
      {
        userId: ana.id,
        type: 'BOARDED',
        title: 'Subió',
        body: 'Subió al micro.',
        passengerId: null,
        tripId: null,
        messageId: null,
        data: null,
        createdAt: now,
      },
    ]);
    await notifications.recordDeliveries([
      { notificationId: sent!.id, deviceId: phone!.id, status: 'FAILED', error: 'MessageTooBig', createdAt: now },
      { notificationId: sent!.id, deviceId: phone!.id, status: 'ACCEPTED', error: '', createdAt: now },
    ]);
    const { rows, total } = await notifications.deliveries({ page: 1, pageSize: 2 });
    expect(total).toBeGreaterThanOrEqual(2);
    expect(rows.map((one) => one.status)).toEqual(['ACCEPTED', 'FAILED']);
    expect(rows[1]).toEqual({
      id: expect.any(BigInt),
      status: 'FAILED',
      error: 'MessageTooBig',
      createdAt: now,
      platform: 'IOS',
      company: { id: sur.id, name: sur.name },
      user: { id: ana.id, firstName: 'Ana', lastName: 'Push' },
      notification: { id: sent!.id, type: 'BOARDED', title: 'Subió' },
    });
    const failed = await notifications.deliveries({ status: 'FAILED', page: 1, pageSize: 1 });
    expect(failed.rows.map((one) => one.id)).toEqual([rows[1]!.id]);
    expect(failed.total).toBeLessThan(total);
    const next = await notifications.deliveries({ page: 2, pageSize: 1 });
    expect(next.rows.map((one) => one.id)).toEqual([rows[1]!.id]);
  });
});
