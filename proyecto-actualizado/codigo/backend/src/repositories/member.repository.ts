import type { MemberRole, MemberRoute, MemberStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { assertCompanyScope, companyData, companyWhere, type CompanyScope } from './company-scope';
import { asTx, dbOf, type Tx } from './transaction';

/** Un rol de una persona en la empresa (tabla company_member), con los datos de la persona. */
export interface MemberRecord {
  id: bigint;
  userId: bigint;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string;
  userStatus: 'ACTIVE' | 'DELETED';
  role: MemberRole;
  status: MemberStatus;
  deactivatedAt: Date | null;
  createdAt: Date;
}

export interface MemberRouteRecord extends Omit<MemberRoute, 'id'> {
  id: bigint;
}

export interface MemberFilter {
  role?: MemberRole;
  status?: MemberStatus;
  page: number;
  pageSize: number;
}

/** Lo que se escribe en la fila; el service decide los valores (E-02). */
export interface MemberChanges {
  role?: MemberRole;
  status?: MemberStatus;
  deactivatedAt?: Date | null;
}

/** Lo que quedó sin ese conductor (RN-09, D-45). */
export interface UnassignedDriver {
  routeIds: bigint[];
  vehicleIds: bigint[];
}

export interface MemberRepository {
  list(scope: CompanyScope, filter: MemberFilter): Promise<{ data: MemberRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<MemberRecord | null>;
  /** Recorridos de la empresa que maneja esa persona. */
  routesOf(scope: CompanyScope, userId: bigint): Promise<MemberRouteRecord[]>;
  /** Los recorridos de la empresa de cada una de esas personas, en una sola consulta (E-02). */
  routesOfDrivers(scope: CompanyScope, userIds: bigint[]): Promise<Map<bigint, MemberRouteRecord[]>>;
  /** Si maneja un viaje en curso de la empresa. */
  hasTripInProgress(scope: CompanyScope, userId: bigint, tx?: Tx): Promise<boolean>;
  /**
   * Corre `work` en una transacción que bloquea la fila de la empresa (`SELECT … FOR UPDATE`):
   * los cambios de miembros de una misma empresa van de a uno, así lo que el service revisa
   * adentro sigue valiendo hasta que termina.
   */
  withCompanyLock<T>(scope: CompanyScope, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** Administradores activos, con la cuenta activa, sin contar a ese miembro. */
  countOtherActiveAdmins(scope: CompanyScope, exceptId: bigint, tx?: Tx): Promise<number>;
  /** Escribe el cambio. Si la persona ya tiene ese rol en la empresa, ROLE_TAKEN. */
  applyChanges(scope: CompanyScope, id: bigint, changes: MemberChanges, tx?: Tx): Promise<MemberRecord | 'ROLE_TAKEN'>;
  /** Deja sin ese conductor a sus recorridos y a sus vehículos (como habitual) de la empresa. */
  unassignDriver(scope: CompanyScope, userId: bigint, tx?: Tx): Promise<UnassignedDriver>;
  /**
   * Le da ese rol a la persona, activo: lo crea o reactiva el que tenía. Devuelve también el
   * estado anterior (null si no lo tenía).
   */
  activateRole(
    scope: CompanyScope,
    userId: bigint,
    role: MemberRole,
    now: Date,
    tx?: Tx,
  ): Promise<{ member: MemberRecord; previousStatus: MemberStatus | null }>;
}

const select = {
  id: true,
  userId: true,
  role: true,
  status: true,
  deactivatedAt: true,
  createdAt: true,
  user: { select: { firstName: true, lastName: true, email: true, phone: true, status: true } },
} as const;

interface Row {
  id: bigint;
  userId: bigint;
  role: MemberRole;
  status: MemberStatus;
  deactivatedAt: Date | null;
  createdAt: Date;
  user: { firstName: string; lastName: string; email: string | null; phone: string; status: 'ACTIVE' | 'DELETED' };
}

const toRecord = ({ user, ...row }: Row): MemberRecord => ({
  ...row,
  firstName: user.firstName,
  lastName: user.lastName,
  email: user.email,
  phone: user.phone,
  userStatus: user.status,
});

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export function createMemberRepository(prisma: PrismaClient): MemberRepository {
  return {
    async list(scope, { role, status, page, pageSize }) {
      const where = companyWhere(scope, { ...(role && { role }), ...(status && { status }) });
      const [rows, total] = await Promise.all([
        prisma.companyMember.findMany({
          where,
          select,
          orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.companyMember.count({ where }),
      ]);
      return { data: rows.map(toRecord), total };
    },

    async findById(scope, id, tx) {
      const row = await dbOf(prisma, tx).companyMember.findFirst({ where: companyWhere(scope, { id }), select });
      return row ? toRecord(row) : null;
    },

    routesOf: (scope, userId) =>
      prisma.route.findMany({
        where: companyWhere(scope, { driverId: userId }),
        select: { id: true, name: true, direction: true, status: true },
        orderBy: { name: 'asc' },
      }),

    async routesOfDrivers(scope, userIds) {
      const byDriver = new Map<bigint, MemberRouteRecord[]>();
      if (userIds.length === 0) return byDriver;
      const rows = await prisma.route.findMany({
        where: companyWhere(scope, { driverId: { in: userIds } }),
        select: { id: true, name: true, direction: true, status: true, driverId: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      for (const { driverId, ...route } of rows) {
        // El filtro deja solo recorridos con uno de esos conductores.
        byDriver.set(driverId!, [...(byDriver.get(driverId!) ?? []), route]);
      }
      return byDriver;
    },

    async hasTripInProgress(scope, userId, tx) {
      return (
        (await dbOf(prisma, tx).trip.count({
          where: companyWhere(scope, { driverId: userId, status: 'IN_PROGRESS' as const }),
        })) > 0
      );
    },

    withCompanyLock(scope, work) {
      assertCompanyScope(scope);
      return prisma.$transaction(async (client) => {
        await client.$queryRaw`SELECT id FROM company WHERE id = ${scope.companyId} FOR UPDATE`;
        return work(asTx(client));
      });
    },

    countOtherActiveAdmins: (scope, exceptId, tx) =>
      dbOf(prisma, tx).companyMember.count({
        where: companyWhere(scope, {
          id: { not: exceptId },
          role: 'ADMIN' as const,
          status: 'ACTIVE' as const,
          user: { status: 'ACTIVE' as const },
        }),
      }),

    async applyChanges(scope, id, changes, tx) {
      const db = dbOf(prisma, tx);
      if (!(await db.companyMember.findFirst({ where: companyWhere(scope, { id }), select: { id: true } }))) {
        throw new Error(`company_member ${id} is not in company ${scope.companyId}`);
      }
      try {
        return toRecord(await db.companyMember.update({ where: { id }, data: changes, select }));
      } catch (error) {
        if (isUniqueViolation(error)) return 'ROLE_TAKEN';
        throw error;
      }
    },

    async unassignDriver(scope, userId, tx) {
      const db = dbOf(prisma, tx);
      const routes = await db.route.findMany({
        where: companyWhere(scope, { driverId: userId }),
        select: { id: true },
      });
      const routeIds = routes.map((route) => route.id);
      await db.route.updateMany({ where: companyWhere(scope, { id: { in: routeIds } }), data: { driverId: null } });
      const vehicles = await db.vehicle.findMany({
        where: companyWhere(scope, { regularDriverId: userId }),
        select: { id: true },
      });
      const vehicleIds = vehicles.map((vehicle) => vehicle.id);
      await db.vehicle.updateMany({
        where: companyWhere(scope, { id: { in: vehicleIds } }),
        data: { regularDriverId: null },
      });
      return { routeIds, vehicleIds };
    },

    async activateRole(scope, userId, role, now, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const key = { userId_companyId_role: { userId, companyId: scope.companyId, role } };
      const before = await db.companyMember.findUnique({ where: key, select: { status: true } });
      const row = await db.companyMember.upsert({
        where: key,
        update: { status: 'ACTIVE', deactivatedAt: null },
        create: companyData(scope, { userId, role, createdAt: now }),
        select,
      });
      return { member: toRecord(row), previousStatus: before?.status ?? null };
    },
  };
}
