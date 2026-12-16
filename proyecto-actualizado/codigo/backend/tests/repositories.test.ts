import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createChangeLogRepository } from '../src/repositories/change-log.repository';
import { createCompanyRepository } from '../src/repositories/company.repository';
import { createFamilyMemberRepository } from '../src/repositories/family-member.repository';
import { createInvitationRepository, statusWhere } from '../src/repositories/invitation.repository';
import { createPassengerRepository } from '../src/repositories/passenger.repository';
import { createMemberRepository } from '../src/repositories/member.repository';
import { createCompanyAccessRepository } from '../src/repositories/company-access.repository';
import { createParameterRepository } from '../src/repositories/parameter.repository';
import { createSessionRepository } from '../src/repositories/session.repository';
import { createTransactions } from '../src/repositories/transaction';
import { createUserRepository } from '../src/repositories/user.repository';

/**
 * Prisma falso: cada método es un vi.fn y las transacciones corren con el mismo cliente.
 * Prueba qué consultas arma cada repository (en especial, que siempre filtre por la empresa
 * activa, RN-08). Que esas consultas funcionen contra MySQL lo prueban los tests de integración.
 */
function fakePrisma() {
  const model = () => ({
    findMany: vi.fn(async () => [] as unknown[]),
    findFirst: vi.fn(async () => null as unknown),
    findFirstOrThrow: vi.fn(async () => ({}) as unknown),
    findUnique: vi.fn(async () => null as unknown),
    findUniqueOrThrow: vi.fn(async () => ({}) as unknown),
    count: vi.fn(async () => 0),
    create: vi.fn(async () => ({}) as unknown),
    update: vi.fn(async () => ({}) as unknown),
    updateMany: vi.fn(async () => ({ count: 0 })),
    upsert: vi.fn(async () => ({}) as unknown),
  });
  const prisma = {
    company: model(),
    companyMember: model(),
    familyMember: model(),
    invitation: model(),
    passenger: model(),
    route: model(),
    vehicle: model(),
    trip: model(),
    user: model(),
    session: model(),
    changeLog: model(),
    parameter: model(),
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return { prisma, client: prisma as unknown as PrismaClient };
}

const scope = { companyId: 7n };
const now = new Date('2026-12-16T12:00:00Z');
const user = { firstName: 'Ana', lastName: 'Pérez', email: 'ana@test.local', phone: '099', status: 'ACTIVE' };
const memberRow = (data: object = {}) => ({
  id: 3n,
  userId: 5n,
  role: 'DRIVER',
  status: 'ACTIVE',
  deactivatedAt: null,
  createdAt: now,
  user,
  ...data,
});

describe('member repository (RN-08, RN-07, RN-09)', () => {
  it('[RN-08] lists only the active company, with filters and pages', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findMany.mockResolvedValueOnce([memberRow()]);
    prisma.companyMember.count.mockResolvedValueOnce(11);
    const result = await createMemberRepository(client).list(scope, {
      role: 'DRIVER',
      status: 'ACTIVE',
      page: 3,
      pageSize: 5,
    });

    expect(result).toEqual({
      total: 11,
      data: [expect.objectContaining({ id: 3n, firstName: 'Ana', userStatus: 'ACTIVE' })],
    });
    expect(prisma.companyMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { role: 'DRIVER', status: 'ACTIVE', companyId: 7n }, skip: 10, take: 5 }),
    );
    expect(prisma.companyMember.count).toHaveBeenCalledWith({
      where: { role: 'DRIVER', status: 'ACTIVE', companyId: 7n },
    });
  });

  it('[RN-08] finds a member, routes and trips only inside the active company', async () => {
    const { prisma, client } = fakePrisma();
    const members = createMemberRepository(client);
    expect(await members.findById(scope, 3n)).toBeNull();
    prisma.companyMember.findFirst.mockResolvedValueOnce(memberRow());
    expect(await members.findById(scope, 3n)).toMatchObject({ id: 3n, email: 'ana@test.local' });
    expect(prisma.companyMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3n, companyId: 7n } }),
    );

    await members.routesOf(scope, 5n);
    expect(prisma.route.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { driverId: 5n, companyId: 7n } }),
    );

    prisma.trip.count.mockResolvedValueOnce(1);
    expect(await members.hasTripInProgress(scope, 5n)).toBe(true);
    expect(prisma.trip.count).toHaveBeenCalledWith({ where: { driverId: 5n, status: 'IN_PROGRESS', companyId: 7n } });
  });

  it('[RN-07] runs the work in a transaction that locks the company row', async () => {
    const { prisma, client } = fakePrisma();
    const result = await createMemberRepository(client).withCompanyLock(scope, async (tx) => {
      expect(tx).toBe(prisma);
      return 'done';
    });
    expect(result).toBe('done');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
  });

  it('[RN-07] counts the other active administrators with an active account', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.count.mockResolvedValueOnce(2);
    expect(await createMemberRepository(client).countOtherActiveAdmins(scope, 3n)).toBe(2);
    expect(prisma.companyMember.count).toHaveBeenCalledWith({
      where: { id: { not: 3n }, role: 'ADMIN', status: 'ACTIVE', user: { status: 'ACTIVE' }, companyId: 7n },
    });
  });

  it('[RN-08] applies a change only to a member of the active company; a repeated role is ROLE_TAKEN', async () => {
    const { prisma, client } = fakePrisma();
    const members = createMemberRepository(client);
    await expect(members.applyChanges(scope, 3n, { status: 'INACTIVE' })).rejects.toThrow('is not in company 7');

    prisma.companyMember.findFirst.mockResolvedValue({ id: 3n });
    prisma.companyMember.update.mockResolvedValueOnce(memberRow({ status: 'INACTIVE', deactivatedAt: now }));
    expect(await members.applyChanges(scope, 3n, { status: 'INACTIVE', deactivatedAt: now })).toMatchObject({
      status: 'INACTIVE',
    });
    expect(prisma.companyMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3n, companyId: 7n } }),
    );
    expect(prisma.companyMember.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3n }, data: { status: 'INACTIVE', deactivatedAt: now } }),
    );

    prisma.companyMember.update.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    expect(await members.applyChanges(scope, 3n, { role: 'ADMIN' })).toBe('ROLE_TAKEN');
    prisma.companyMember.update.mockRejectedValueOnce(new Error('connection lost'));
    await expect(members.applyChanges(scope, 3n, { role: 'ADMIN' })).rejects.toThrow('connection lost');
  });

  it('[RN-09] unassigns the routes and vehicles of a driver only in the active company', async () => {
    const { prisma, client } = fakePrisma();
    prisma.route.findMany.mockResolvedValueOnce([{ id: 40n }]);
    prisma.vehicle.findMany.mockResolvedValueOnce([{ id: 50n }]);

    expect(await createMemberRepository(client).unassignDriver(scope, 5n)).toEqual({
      routeIds: [40n],
      vehicleIds: [50n],
    });
    expect(prisma.route.findMany).toHaveBeenCalledWith({
      where: { driverId: 5n, companyId: 7n },
      select: { id: true },
    });
    expect(prisma.route.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [40n] }, companyId: 7n },
      data: { driverId: null },
    });
    expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [50n] }, companyId: 7n },
      data: { regularDriverId: null },
    });
  });

  it('[E-02] activates a role: creates it, or reactivates it and says how it was', async () => {
    const { prisma, client } = fakePrisma();
    const members = createMemberRepository(client);
    prisma.companyMember.upsert.mockResolvedValue(memberRow());

    expect(await members.activateRole(scope, 5n, 'DRIVER', now)).toMatchObject({ previousStatus: null });
    expect(prisma.companyMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_companyId_role: { userId: 5n, companyId: 7n, role: 'DRIVER' } },
        update: { status: 'ACTIVE', deactivatedAt: null },
        create: { userId: 5n, role: 'DRIVER', createdAt: now, companyId: 7n },
      }),
    );

    prisma.companyMember.findUnique.mockResolvedValueOnce({ status: 'INACTIVE' });
    expect(await members.activateRole(scope, 5n, 'DRIVER', now)).toMatchObject({ previousStatus: 'INACTIVE' });
  });
});

describe('company repository (RN-01, E-01)', () => {
  const companyRow = {
    id: 7n,
    name: 'Sur',
    country: 'UY',
    timeZone: 'America/Montevideo',
    taxId: null,
    contactName: 'Laura',
    contactPhone: '099',
    contactEmail: 'laura@sur.uy',
    status: 'TRIAL',
    trialEndsOn: new Date('2027-01-15T00:00:00Z'),
    billingDay: 16,
    createdAt: now,
  };

  it('[RN-01] creates the company with its trial end as a date', async () => {
    const { prisma, client } = fakePrisma();
    prisma.company.create.mockResolvedValueOnce(companyRow);
    const data = {
      name: companyRow.name,
      country: companyRow.country,
      timeZone: companyRow.timeZone,
      contactName: companyRow.contactName,
      contactPhone: companyRow.contactPhone,
      contactEmail: companyRow.contactEmail,
      status: 'TRIAL' as const,
      trialEndsOn: '2027-01-15',
      billingDay: 16,
    };

    const company = await createCompanyRepository(client).create(data, now);

    expect(company).toMatchObject({ id: 7n, trialEndsOn: '2027-01-15' });
    expect(prisma.company.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { ...data, trialEndsOn: new Date('2027-01-15T00:00:00Z'), createdAt: now },
      }),
    );
  });

  it('[E-01] [RN-08] reads and changes only the active company', async () => {
    const { prisma, client } = fakePrisma();
    const companies = createCompanyRepository(client);
    expect(await companies.findById(9n)).toBeNull();
    expect(await companies.findCurrent(scope)).toBeNull();
    prisma.company.findUnique.mockResolvedValueOnce({ ...companyRow, trialEndsOn: null });
    expect(await companies.findCurrent(scope)).toMatchObject({ id: 7n, trialEndsOn: null });
    prisma.company.findUnique.mockResolvedValueOnce(companyRow);
    expect(await companies.findById(7n)).toMatchObject({ trialEndsOn: '2027-01-15' });

    prisma.company.update.mockResolvedValueOnce({ ...companyRow, name: 'Sur SA' });
    const updated = await companies.updateCurrent(scope, { name: 'Sur SA' });
    expect(updated.name).toBe('Sur SA');
    expect(prisma.company.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 7n }, data: { name: 'Sur SA' } }),
    );
  });
});

describe('company access repository (A-04, RN-05)', () => {
  it('[A-04] the companies with a current link: roles and families, without repeats, in order', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findMany.mockResolvedValueOnce([{ companyId: 9n }, { companyId: 2n }]);
    prisma.familyMember.findMany.mockResolvedValueOnce([
      { passenger: { companyId: 9n } },
      { passenger: { companyId: 4n } },
    ]);

    expect(await createCompanyAccessRepository(client).accessibleCompanyIds(5n)).toEqual([2n, 4n, 9n]);
    expect(prisma.companyMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 5n, status: 'ACTIVE', company: { status: { in: ['TRIAL', 'ACTIVE'] } } },
      }),
    );
  });

  it('[A-02] the roles in one company, with the status of the company', async () => {
    const { prisma, client } = fakePrisma();
    const companyAccess = createCompanyAccessRepository(client);
    expect(await companyAccess.accessIn(5n, 7n)).toBeNull();

    prisma.company.findUnique.mockResolvedValueOnce({ status: 'SUSPENDED' });
    prisma.companyMember.findMany.mockResolvedValueOnce([{ role: 'ADMIN' }, { role: 'DRIVER' }]);
    prisma.familyMember.findMany.mockResolvedValueOnce([{ type: 'GUARDIAN' }, { type: 'GUARDIAN' }]);
    expect(await companyAccess.accessIn(5n, 7n)).toEqual({
      companyStatus: 'SUSPENDED',
      roles: ['ADMIN', 'DRIVER', 'GUARDIAN'],
    });
  });
});

describe('small repositories', () => {
  it('[RN-71] the change log keeps BigInt values as text', async () => {
    const { prisma, client } = fakePrisma();
    await createChangeLogRepository(client).record(
      { companyId: 7n, userId: 5n, entity: 'company', entityId: 7n, action: 'ENTER', after: { ids: [1n] } },
      now,
    );
    expect(prisma.changeLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ after: { ids: ['1'] }, before: undefined, createdAt: now }),
    });
    await createChangeLogRepository(client).record(
      { companyId: null, userId: 5n, entity: 'x', entityId: 1n, action: 'UPDATE' },
      now,
    );
    expect(prisma.changeLog.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ before: undefined, after: undefined }),
    });
  });

  it('[P-09] reads a parameter, or null if it is not loaded', async () => {
    const { prisma, client } = fakePrisma();
    const parameters = createParameterRepository(client);
    expect(await parameters.getValue('trial_days')).toBeNull();
    prisma.parameter.findUnique.mockResolvedValueOnce({ value: '15' });
    expect(await parameters.getValue('trial_days')).toBe('15');
  });

  it('[A-04] keeps the last company chosen and closes the open rows of a session', async () => {
    const { prisma, client } = fakePrisma();
    await createUserRepository(client).setActiveCompany(5n, 7n);
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { activeCompanyId: 7n } });
    await createSessionRepository(client).closeOpen(5n, 'family', now);
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { userId: 5n, tokenFamily: 'family', revokedAt: null },
      data: { revokedAt: now },
    });
  });

  it('runs a unit of work in one transaction, with its client', async () => {
    const { prisma, client } = fakePrisma();
    expect(await createTransactions(client).run(async (tx) => tx)).toBe(prisma);
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
});

describe('invitation repository (A-01, E-08, RN-02, RN-08)', () => {
  const inviter = { id: 1n, firstName: 'Ana', lastName: 'Pérez' };
  const row = {
    id: 9n,
    companyId: 7n,
    role: 'DRIVER',
    passengerId: null,
    name: 'Juan',
    mobilePhone: '099',
    email: null,
    invitedBy: 1n,
    expiresAt: now,
    usedAt: null,
    usedBy: null,
    canceledAt: null,
    createdAt: now,
    passenger: null,
    invitedByUser: inviter,
  };
  const data = {
    role: 'DRIVER' as const,
    passengerId: null,
    name: 'Juan',
    mobilePhone: '099',
    email: null,
    tokenHash: 'h'.repeat(64),
    invitedBy: 1n,
    expiresAt: now,
  };

  it('[RN-08] creates and lists only in the active company, newest first, by status', async () => {
    const { prisma, client } = fakePrisma();
    const invitations = createInvitationRepository(client);
    prisma.invitation.create.mockResolvedValueOnce(row);
    expect(await invitations.create(scope, data, now)).toMatchObject({ id: 9n, inviter });
    expect(prisma.invitation.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { ...data, createdAt: now, companyId: 7n } }),
    );

    prisma.invitation.findMany.mockResolvedValueOnce([row]);
    prisma.invitation.count.mockResolvedValueOnce(1);
    expect(await invitations.list(scope, { status: 'PENDING', invitedBy: 1n, page: 2, pageSize: 10 }, now)).toEqual({
      data: [expect.objectContaining({ id: 9n })],
      total: 1,
    });
    expect(prisma.invitation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ...statusWhere('PENDING', now), invitedBy: 1n, companyId: 7n },
        skip: 10,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    );
    await invitations.list(scope, { page: 1, pageSize: 50 }, now);
    expect(prisma.invitation.count).toHaveBeenLastCalledWith({ where: { companyId: 7n } });
  });

  it('[E-08] each status has its condition', () => {
    expect(statusWhere('ACCEPTED', now)).toEqual({ usedAt: { not: null } });
    expect(statusWhere('CANCELED', now)).toEqual({ usedAt: null, canceledAt: { not: null } });
    expect(statusWhere('EXPIRED', now)).toEqual({ usedAt: null, canceledAt: null, expiresAt: { lte: now } });
    expect(statusWhere('PENDING', now)).toEqual({ usedAt: null, canceledAt: null, expiresAt: { gt: now } });
  });

  it('[RN-08] finds by id in the active company, and by token in any company', async () => {
    const { prisma, client } = fakePrisma();
    const invitations = createInvitationRepository(client);
    expect(await invitations.findById(scope, 9n)).toBeNull();
    expect(prisma.invitation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 9n, companyId: 7n } }),
    );
    expect(await invitations.findByTokenHash('h')).toBeNull();
    prisma.invitation.findFirst.mockResolvedValueOnce(row);
    expect(await invitations.findById(scope, 9n)).toMatchObject({ id: 9n });
    prisma.invitation.findUnique.mockResolvedValueOnce({ ...row, company: { name: 'Sur', status: 'ACTIVE' } });
    expect(await invitations.findByTokenHash('h')).toMatchObject({ company: { name: 'Sur' }, inviter });
    expect(prisma.invitation.findUnique).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { tokenHash: 'h' } }),
    );
  });

  it('[E-08] renews and cancels only in the active company', async () => {
    const { prisma, client } = fakePrisma();
    const invitations = createInvitationRepository(client);
    await expect(invitations.renew(scope, 9n, 'n', now)).rejects.toThrow('is not in company 7');
    await expect(invitations.cancel(scope, 9n, now)).rejects.toThrow('is not in company 7');

    prisma.invitation.updateMany.mockResolvedValue({ count: 1 });
    prisma.invitation.findUniqueOrThrow.mockResolvedValue(row);
    await invitations.renew(scope, 9n, 'n', now);
    expect(prisma.invitation.updateMany).toHaveBeenCalledWith({
      where: { id: 9n, companyId: 7n },
      data: { tokenHash: 'n', expiresAt: now },
    });
    await invitations.cancel(scope, 9n, now);
    expect(prisma.invitation.updateMany).toHaveBeenLastCalledWith({
      where: { id: 9n, companyId: 7n },
      data: { canceledAt: now },
    });
  });

  it('[RN-02] marks it used only if it still works, in one statement', async () => {
    const { prisma, client } = fakePrisma();
    const invitations = createInvitationRepository(client);
    expect(await invitations.markUsed(9n, 5n, now)).toBe(false);
    prisma.invitation.updateMany.mockResolvedValueOnce({ count: 1 });
    expect(await invitations.markUsed(9n, 5n, now)).toBe(true);
    expect(prisma.invitation.updateMany).toHaveBeenLastCalledWith({
      where: { id: 9n, usedAt: null, canceledAt: null, expiresAt: { gt: now } },
      data: { usedAt: now, usedBy: 5n },
    });
  });
});

describe('passenger and family member repositories (F-14, E-07, RN-08)', () => {
  it('[RN-08] finds a passenger only in the active company', async () => {
    const { prisma, client } = fakePrisma();
    await createPassengerRepository(client).findById(scope, 3n);
    expect(prisma.passenger.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3n, companyId: 7n } }),
    );
  });

  it('[RN-03] knows if someone is an active guardian of a passenger of the company', async () => {
    const { prisma, client } = fakePrisma();
    const family = createFamilyMemberRepository(client);
    expect(await family.isActiveGuardian(scope, 5n, 3n)).toBe(false);
    prisma.familyMember.count.mockResolvedValueOnce(1);
    expect(await family.isActiveGuardian(scope, 5n, 3n)).toBe(true);
    expect(prisma.familyMember.count).toHaveBeenCalledWith({
      where: {
        userId: 5n,
        passengerId: 3n,
        type: 'GUARDIAN',
        deactivatedAt: null,
        passenger: { deactivatedAt: null, companyId: 7n },
      },
    });
  });

  it('[E-07] finds the link, and creates or reactivates it for a passenger of the company', async () => {
    const { prisma, client } = fakePrisma();
    const family = createFamilyMemberRepository(client);
    expect(await family.find(scope, 5n, 3n)).toBeNull();
    prisma.familyMember.findFirst.mockResolvedValueOnce({ id: 4n, type: 'GUARDIAN', deactivatedAt: now });
    expect(await family.find(scope, 5n, 3n)).toEqual({ id: 4n, type: 'GUARDIAN', active: false });
    expect(prisma.familyMember.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 5n, passengerId: 3n, passenger: { companyId: 7n } } }),
    );

    prisma.familyMember.upsert.mockResolvedValueOnce({ id: 4n });
    const link = { userId: 5n, passengerId: 3n, type: 'AUTHORIZED' as const, invitedBy: 1n };
    expect(await family.activate(scope, link, now)).toBe(4n);
    expect(prisma.passenger.findFirstOrThrow).toHaveBeenCalledWith({
      where: { id: 3n, companyId: 7n },
      select: { id: true },
    });
    expect(prisma.familyMember.upsert).toHaveBeenCalledWith({
      where: { userId_passengerId: { userId: 5n, passengerId: 3n } },
      update: { type: 'AUTHORIZED', deactivatedAt: null },
      create: { ...link, createdAt: now },
      select: { id: true },
    });
  });
});
