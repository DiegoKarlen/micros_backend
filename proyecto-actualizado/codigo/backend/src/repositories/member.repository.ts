import type { MemberRole, MemberRoute, MemberStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { changeLogData } from './change-log.repository';
import { companyData, companyWhere, type CompanyScope } from './company-scope';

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

export interface MemberChanges {
  role?: MemberRole;
  status?: MemberStatus;
}

/** Por qué no se aplicó un cambio. */
export type MemberUpdateRefusal = 'LAST_ADMIN' | 'ROLE_TAKEN';

export interface MemberRepository {
  list(scope: CompanyScope, filter: MemberFilter): Promise<{ data: MemberRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint): Promise<MemberRecord | null>;
  /** Recorridos de la empresa que maneja esa persona. */
  routesOf(scope: CompanyScope, userId: bigint): Promise<MemberRouteRecord[]>;
  /** Si maneja un viaje en curso de la empresa (RN-09). */
  hasTripInProgress(scope: CompanyScope, userId: bigint): Promise<boolean>;
  /**
   * Cambia el rol o el estado en una transacción que bloquea la empresa, así dos cambios a la vez
   * no la dejan sin administrador (RN-07, D-44): si quedaría sin ninguno activo, no cambia nada y
   * devuelve LAST_ADMIN. Si la persona ya tiene el rol nuevo, ROLE_TAKEN. Si deja de ser un
   * conductor activo, sus recorridos de la empresa quedan sin conductor (RN-09) y sus vehículos sin
   * conductor habitual (decisión del 16/12). Registra el cambio (RN-71).
   */
  update(
    scope: CompanyScope,
    id: bigint,
    changes: MemberChanges,
    actorId: bigint,
    now: Date,
  ): Promise<MemberRecord | MemberUpdateRefusal>;
  /** Suma el rol conductor a esa persona, o lo reactiva si lo tenía (Yo manejo, E-02). */
  addDriverRole(scope: CompanyScope, userId: bigint, actorId: bigint, now: Date): Promise<MemberRecord>;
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

const isActiveDriver = (member: { role: MemberRole; status: MemberStatus }) =>
  member.role === 'DRIVER' && member.status === 'ACTIVE';

class Refused extends Error {
  constructor(readonly reason: MemberUpdateRefusal) {
    super(reason);
  }
}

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

    async findById(scope, id) {
      const row = await prisma.companyMember.findFirst({ where: companyWhere(scope, { id }), select });
      return row ? toRecord(row) : null;
    },

    routesOf: (scope, userId) =>
      prisma.route.findMany({
        where: companyWhere(scope, { driverId: userId }),
        select: { id: true, name: true, direction: true, status: true },
        orderBy: { name: 'asc' },
      }),

    async hasTripInProgress(scope, userId) {
      return (
        (await prisma.trip.count({
          where: companyWhere(scope, { driverId: userId, status: 'IN_PROGRESS' as const }),
        })) > 0
      );
    },

    async update(scope, id, changes, actorId, now) {
      try {
        const row = await prisma.$transaction(async (tx) => {
          // Bloquea la empresa: los cambios de miembros de una misma empresa van de a uno.
          await tx.$queryRaw`SELECT id FROM company WHERE id = ${scope.companyId} FOR UPDATE`;
          const before = await tx.companyMember.findFirstOrThrow({ where: companyWhere(scope, { id }), select });

          let after: Row;
          try {
            after = await tx.companyMember.update({
              where: { id },
              data: {
                ...changes,
                ...(changes.status === 'INACTIVE' && before.status === 'ACTIVE' && { deactivatedAt: now }),
                ...(changes.status === 'ACTIVE' && { deactivatedAt: null }),
              },
              select,
            });
          } catch (error) {
            if (isUniqueViolation(error)) throw new Refused('ROLE_TAKEN');
            throw error;
          }

          const admins = await tx.companyMember.count({
            where: companyWhere(scope, {
              role: 'ADMIN' as const,
              status: 'ACTIVE' as const,
              user: { status: 'ACTIVE' as const },
            }),
          });
          if (admins === 0) throw new Refused('LAST_ADMIN');

          let unassignedRouteIds: bigint[] = [];
          let unassignedVehicleIds: bigint[] = [];
          if (isActiveDriver(before) && !isActiveDriver(after)) {
            const routes = await tx.route.findMany({
              where: companyWhere(scope, { driverId: before.userId }),
              select: { id: true },
            });
            unassignedRouteIds = routes.map((route) => route.id);
            await tx.route.updateMany({
              where: companyWhere(scope, { id: { in: unassignedRouteIds } }),
              data: { driverId: null },
            });
            // También deja de ser el conductor habitual de sus vehículos (decisión del 16/12).
            const vehicles = await tx.vehicle.findMany({
              where: companyWhere(scope, { regularDriverId: before.userId }),
              select: { id: true },
            });
            unassignedVehicleIds = vehicles.map((vehicle) => vehicle.id);
            await tx.vehicle.updateMany({
              where: companyWhere(scope, { id: { in: unassignedVehicleIds } }),
              data: { regularDriverId: null },
            });
          }

          await tx.changeLog.create({
            data: changeLogData(
              {
                companyId: scope.companyId,
                userId: actorId,
                entity: 'company_member',
                entityId: id,
                action: after.status === 'INACTIVE' && before.status === 'ACTIVE' ? 'DEACTIVATE' : 'UPDATE',
                before: { role: before.role, status: before.status },
                after: {
                  role: after.role,
                  status: after.status,
                  ...(unassignedRouteIds.length > 0 && { unassignedRouteIds }),
                  ...(unassignedVehicleIds.length > 0 && { unassignedVehicleIds }),
                },
              },
              now,
            ),
          });
          return after;
        });
        return toRecord(row);
      } catch (error) {
        if (error instanceof Refused) return error.reason;
        throw error;
      }
    },

    async addDriverRole(scope, userId, actorId, now) {
      const row = await prisma.$transaction(async (tx) => {
        const key = { userId_companyId_role: { userId, companyId: scope.companyId, role: 'DRIVER' as const } };
        const before = await tx.companyMember.findUnique({ where: key, select: { status: true } });
        const member = await tx.companyMember.upsert({
          where: key,
          update: { status: 'ACTIVE', deactivatedAt: null },
          create: companyData(scope, { userId, role: 'DRIVER' as const, createdAt: now }),
          select,
        });
        await tx.changeLog.create({
          data: changeLogData(
            {
              companyId: scope.companyId,
              userId: actorId,
              entity: 'company_member',
              entityId: member.id,
              action: before ? 'UPDATE' : 'CREATE',
              before: before ? { role: 'DRIVER', status: before.status } : null,
              after: { role: 'DRIVER', status: 'ACTIVE' },
            },
            now,
          ),
        });
        return member;
      });
      return toRecord(row);
    },
  };
}
