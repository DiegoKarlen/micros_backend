import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { dbOf, type Tx } from './transaction';

/**
 * Una fila del registro de cambios (E-09, RN-71): quién hizo qué, sobre qué y cuándo.
 * `action` sigue el doc 7 (CREATE, UPDATE, DEACTIVATE…), más ENTER: la entrada del
 * administrador del sistema a una empresa (P-12, D-45).
 */
export interface ChangeLogEntry {
  companyId: bigint | null;
  userId: bigint;
  entity: string;
  entityId: bigint;
  action: 'CREATE' | 'UPDATE' | 'DEACTIVATE' | 'ENTER';
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface ChangeLogRepository {
  /** Guarda la fila; con `tx`, dentro de esa transacción. */
  record(entry: ChangeLogEntry, now: Date, tx?: Tx): Promise<void>;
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
  };
}
