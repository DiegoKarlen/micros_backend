import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/**
 * Una fila del registro de cambios (E-09, RN-71): quién hizo qué, sobre qué y cuándo.
 * `action` sigue el doc 7 (CREATE, UPDATE, DEACTIVATE…), más ENTER: la entrada del
 * administrador del sistema a una empresa (P-12, D-45).
 */
export interface ChangeLogEntry {
  companyId: bigint | null;
  /** Quién lo hizo. null: el sistema, en una tarea programada (17/12). */
  userId: bigint | null;
  entity: string;
  entityId: bigint;
  /** El pasajero al que se refiere el cambio, para ver su historial completo (E-09). */
  passengerId?: bigint | null;
  action: 'CREATE' | 'UPDATE' | 'DEACTIVATE' | 'ENTER';
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

/** Una fila guardada, con quién la hizo. */
export interface ChangeLogRecord {
  id: bigint;
  createdAt: Date;
  /** null: lo hizo el sistema (17/12). */
  user: { id: bigint; firstName: string; lastName: string; isSystemAdmin: boolean } | null;
  entity: string;
  entityId: bigint;
  passengerId: bigint | null;
  /** El pasajero de `passengerId`, aunque esté dado de baja; null si el cambio no toca a ninguno. */
  passenger: { firstName: string; lastName: string } | null;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** Filtros de la consulta (E-09): `from` inclusive y `to` exclusivo, como instantes UTC. */
export interface ChangeLogFilter {
  entity?: string;
  entityId?: bigint;
  passengerId?: bigint;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

export interface ChangeLogRepository {
  /** Guarda la fila; con `tx`, dentro de esa transacción. */
  record(entry: ChangeLogEntry, now: Date, tx?: Tx): Promise<void>;
  /** Las filas de la empresa activa, de la más nueva a la más vieja (E-09, RN-08). */
  list(scope: CompanyScope, filter: ChangeLogFilter): Promise<{ data: ChangeLogRecord[]; total: number }>;
  /**
   * Los nombres de esas familias y de esos miembros del equipo de la empresa activa, en una consulta
   * por tabla (E-09): un miembro dado de baja también. Lo que no es de la empresa no está.
   */
  namesOf(
    scope: CompanyScope,
    ids: { familyIds: bigint[]; memberIds: bigint[] },
  ): Promise<{ families: Map<bigint, string>; members: Map<bigint, string> }>;
}

/** Los BigInt y las fechas no entran en un JSON tal cual: se guardan como texto. */
function toJson(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined {
  if (!value) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item)),
  ) as Prisma.InputJsonValue;
}

export function createChangeLogRepository(prisma: PrismaClient): ChangeLogRepository {
  return {
    async record(entry, now, tx) {
      await dbOf(prisma, tx).changeLog.create({
        data: { ...entry, before: toJson(entry.before), after: toJson(entry.after), createdAt: now },
      });
    },

    async list(scope, { entity, entityId, passengerId, from, to, page, pageSize }) {
      const where = companyWhere(scope, {
        ...(entity && { entity }),
        ...(entityId !== undefined && { entityId }),
        ...(passengerId !== undefined && { passengerId }),
        ...((from || to) && { createdAt: { ...(from && { gte: from }), ...(to && { lt: to }) } }),
      });
      const [rows, total] = await Promise.all([
        prisma.changeLog.findMany({
          where,
          select: {
            id: true,
            createdAt: true,
            entity: true,
            entityId: true,
            passengerId: true,
            action: true,
            before: true,
            after: true,
            user: { select: { id: true, firstName: true, lastName: true, isSystemAdmin: true } },
            passenger: { select: { firstName: true, lastName: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.changeLog.count({ where }),
      ]);
      return {
        data: rows.map((row) => ({
          ...row,
          before: row.before as Record<string, unknown> | null,
          after: row.after as Record<string, unknown> | null,
        })),
        total,
      };
    },

    async namesOf(scope, { familyIds, memberIds }) {
      const [families, members] = await Promise.all([
        familyIds.length === 0
          ? []
          : prisma.family.findMany({
              where: companyWhere(scope, { id: { in: familyIds } }),
              select: { id: true, name: true },
            }),
        memberIds.length === 0
          ? []
          : prisma.companyMember.findMany({
              where: companyWhere(scope, { id: { in: memberIds } }),
              select: { id: true, user: { select: { firstName: true, lastName: true } } },
            }),
      ]);
      return {
        families: new Map(families.map((family) => [family.id, family.name])),
        members: new Map(members.map((member) => [member.id, `${member.user.firstName} ${member.user.lastName}`])),
      };
    },
  };
}
