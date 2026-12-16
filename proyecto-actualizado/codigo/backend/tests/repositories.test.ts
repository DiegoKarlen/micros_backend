import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../src/generated/prisma/client';
import { changeLogData, createChangeLogRepository } from '../src/repositories/change-log.repository';
import { createCompanyRepository } from '../src/repositories/company.repository';
import { createMemberRepository } from '../src/repositories/member.repository';
import { createMembershipRepository } from '../src/repositories/membership.repository';
import { createParameterRepository } from '../src/repositories/parameter.repository';
import { createSessionRepository } from '../src/repositories/session.repository';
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

  it('[RN-09] deactivating a driver locks the company, unassigns its routes and logs it', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findFirstOrThrow.mockResolvedValueOnce(memberRow());
    prisma.companyMember.update.mockResolvedValueOnce(memberRow({ status: 'INACTIVE', deactivatedAt: now }));
    prisma.companyMember.count.mockResolvedValueOnce(1);
    prisma.route.findMany.mockResolvedValueOnce([{ id: 40n }]);
    prisma.vehicle.findMany.mockResolvedValueOnce([{ id: 50n }]);

    const result = await createMemberRepository(client).update(scope, 3n, { status: 'INACTIVE' }, 1n, now);

    expect(result).toMatchObject({ status: 'INACTIVE' });
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(prisma.companyMember.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 3n }, data: { status: 'INACTIVE', deactivatedAt: now } }),
    );
    expect(prisma.route.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [40n] }, companyId: 7n },
      data: { driverId: null },
    });
    expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [50n] }, companyId: 7n },
      data: { regularDriverId: null },
    });
    expect(prisma.changeLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEACTIVATE',
        entity: 'company_member',
        companyId: 7n,
        userId: 1n,
        after: { role: 'DRIVER', status: 'INACTIVE', unassignedRouteIds: ['40'], unassignedVehicleIds: ['50'] },
      }),
    });
  });

  it('[RN-07] refuses a change that leaves the company without an administrator', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findFirstOrThrow.mockResolvedValueOnce(memberRow({ role: 'ADMIN' }));
    prisma.companyMember.update.mockResolvedValueOnce(memberRow({ role: 'DRIVER' }));
    prisma.companyMember.count.mockResolvedValueOnce(0);

    expect(await createMemberRepository(client).update(scope, 3n, { role: 'DRIVER' }, 1n, now)).toBe('LAST_ADMIN');
    expect(prisma.changeLog.create).not.toHaveBeenCalled();
  });

  it('a repeated role is ROLE_TAKEN; any other error goes up', async () => {
    const { prisma, client } = fakePrisma();
    const members = createMemberRepository(client);
    prisma.companyMember.findFirstOrThrow.mockResolvedValue(memberRow());
    prisma.companyMember.update.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    expect(await members.update(scope, 3n, { role: 'ADMIN' }, 1n, now)).toBe('ROLE_TAKEN');

    prisma.companyMember.update.mockRejectedValueOnce(new Error('connection lost'));
    await expect(members.update(scope, 3n, { role: 'ADMIN' }, 1n, now)).rejects.toThrow('connection lost');
  });

  it('reactivating clears the deactivation date and changing the role keeps the routes of a driver that stays', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findFirstOrThrow.mockResolvedValueOnce(memberRow({ role: 'ADMIN', status: 'INACTIVE' }));
    prisma.companyMember.update.mockResolvedValueOnce(memberRow({ role: 'ADMIN' }));
    prisma.companyMember.count.mockResolvedValueOnce(1);

    await createMemberRepository(client).update(scope, 3n, { status: 'ACTIVE' }, 1n, now);
    expect(prisma.companyMember.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'ACTIVE', deactivatedAt: null } }),
    );
    expect(prisma.route.updateMany).not.toHaveBeenCalled();
    expect(prisma.changeLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'UPDATE' }) });
  });

  it('[E-02] Yo manejo creates the driver role, or reactivates it', async () => {
    const { prisma, client } = fakePrisma();
    const members = createMemberRepository(client);
    prisma.companyMember.upsert.mockResolvedValue(memberRow());

    await members.addDriverRole(scope, 5n, 5n, now);
    expect(prisma.companyMember.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_companyId_role: { userId: 5n, companyId: 7n, role: 'DRIVER' } },
        create: { userId: 5n, role: 'DRIVER', createdAt: now, companyId: 7n },
      }),
    );
    expect(prisma.changeLog.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ action: 'CREATE' }) });

    prisma.companyMember.findUnique.mockResolvedValueOnce({ status: 'INACTIVE' });
    await members.addDriverRole(scope, 5n, 5n, now);
    expect(prisma.changeLog.create).toHaveBeenLastCalledWith({ data: expect.objectContaining({ action: 'UPDATE' }) });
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

  it('[RN-01] registers the company, its first administrator and the active company in one transaction', async () => {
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

    const company = await createCompanyRepository(client).register(data, 5n, now);

    expect(company).toMatchObject({ id: 7n, trialEndsOn: '2027-01-15' });
    expect(prisma.company.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ trialEndsOn: new Date('2027-01-15T00:00:00Z') }) }),
    );
    expect(prisma.companyMember.create).toHaveBeenCalledWith({
      data: { userId: 5n, companyId: 7n, role: 'ADMIN', createdAt: now },
    });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: 5n }, data: { activeCompanyId: 7n } });
    expect(prisma.changeLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'CREATE' }) });
  });

  it('[E-01] reads and changes the active company, logging the before and after', async () => {
    const { prisma, client } = fakePrisma();
    const companies = createCompanyRepository(client);
    expect(await companies.findById(9n)).toBeNull();
    expect(await companies.findCurrent(scope)).toBeNull();
    prisma.company.findUnique.mockResolvedValueOnce({ ...companyRow, trialEndsOn: null });
    expect(await companies.findCurrent(scope)).toMatchObject({ id: 7n, trialEndsOn: null });
    prisma.company.findUnique.mockResolvedValueOnce(companyRow);
    expect(await companies.findById(7n)).toMatchObject({ trialEndsOn: '2027-01-15' });

    prisma.company.findUniqueOrThrow.mockResolvedValueOnce(companyRow);
    prisma.company.update.mockResolvedValueOnce({ ...companyRow, name: 'Sur SA' });
    const updated = await companies.updateCurrent(scope, { name: 'Sur SA' }, 5n, now);
    expect(updated.name).toBe('Sur SA');
    expect(prisma.company.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 7n } }));
    expect(prisma.changeLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'UPDATE', before: { name: 'Sur' }, after: { name: 'Sur SA' } }),
    });
  });
});

describe('membership repository (A-04, RN-05)', () => {
  it('[A-04] the companies with a current link: roles and families, without repeats, in order', async () => {
    const { prisma, client } = fakePrisma();
    prisma.companyMember.findMany.mockResolvedValueOnce([{ companyId: 9n }, { companyId: 2n }]);
    prisma.familyMember.findMany.mockResolvedValueOnce([
      { passenger: { companyId: 9n } },
      { passenger: { companyId: 4n } },
    ]);

    expect(await createMembershipRepository(client).accessibleCompanyIds(5n)).toEqual([2n, 4n, 9n]);
    expect(prisma.companyMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 5n, status: 'ACTIVE', company: { status: { in: ['TRIAL', 'ACTIVE'] } } },
      }),
    );
  });

  it('[A-02] the roles in one company, with the status of the company', async () => {
    const { prisma, client } = fakePrisma();
    const memberships = createMembershipRepository(client);
    expect(await memberships.accessIn(5n, 7n)).toBeNull();

    prisma.company.findUnique.mockResolvedValueOnce({ status: 'SUSPENDED' });
    prisma.companyMember.findMany.mockResolvedValueOnce([{ role: 'ADMIN' }, { role: 'DRIVER' }]);
    prisma.familyMember.findMany.mockResolvedValueOnce([{ type: 'GUARDIAN' }, { type: 'GUARDIAN' }]);
    expect(await memberships.accessIn(5n, 7n)).toEqual({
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
    expect(
      changeLogData({ companyId: null, userId: 5n, entity: 'x', entityId: 1n, action: 'UPDATE' }, now),
    ).toMatchObject({ before: undefined, after: undefined });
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
});
