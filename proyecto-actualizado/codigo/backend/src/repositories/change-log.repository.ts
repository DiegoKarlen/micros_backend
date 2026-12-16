import type { Prisma, PrismaClient } from '../generated/prisma/client';

/**
 * Una fila del registro de cambios (E-09, RN-71): quién hizo qué, sobre qué y cuándo.
 * `action` sigue el doc 7 (CREATE, UPDATE, DEACTIVATE…), más ENTER: la entrada del
 * administrador del sistema a una empresa (P-12).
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
  record(entry: ChangeLogEntry, now: Date): Promise<void>;
}

/** Los BigInt y las fechas no entran en un JSON tal cual: se guardan como texto. */
function toJson(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined {
  if (!value) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) => (typeof item === 'bigint' ? item.toString() : item)),
  ) as Prisma.InputJsonValue;
}

/** Los datos de la fila, para crearla con el cliente o dentro de una transacción. */
export function changeLogData(entry: ChangeLogEntry, now: Date): Prisma.ChangeLogUncheckedCreateInput {
  return { ...entry, before: toJson(entry.before), after: toJson(entry.after), createdAt: now };
}

export function createChangeLogRepository(prisma: PrismaClient): ChangeLogRepository {
  return {
    async record(entry, now) {
      await prisma.changeLog.create({ data: changeLogData(entry, now) });
    },
  };
}
