import type { PrismaClient } from '../generated/prisma/client';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

export interface QuickMessageRecord {
  id: bigint;
  text: string;
  /** Null: frase general del sistema. */
  companyId: bigint | null;
  sortOrder: number;
}

/** QuickMessageRepository (doc 8, módulo 15): las frases del viaje (N-12). */
export interface QuickMessageRepository {
  /** Las generales activas y las activas de la empresa: primero las generales, cada grupo en su orden. */
  list(scope: CompanyScope): Promise<QuickMessageRecord[]>;
  /** Una activa de la empresa. Una general o de otra empresa no existe para esta. */
  find(scope: CompanyScope, id: bigint, tx?: Tx): Promise<QuickMessageRecord | null>;
  /** La agrega al final de las de la empresa. */
  create(scope: CompanyScope, text: string, tx?: Tx): Promise<QuickMessageRecord>;
  update(
    scope: CompanyScope,
    id: bigint,
    changes: { text?: string; sortOrder?: number },
    tx?: Tx,
  ): Promise<QuickMessageRecord>;
  deactivate(scope: CompanyScope, id: bigint, tx?: Tx): Promise<void>;
}

const select = { id: true, text: true, companyId: true, sortOrder: true } as const;

export function createQuickMessageRepository(prisma: PrismaClient): QuickMessageRepository {
  return {
    async list(scope) {
      const rows = await prisma.quickMessage.findMany({
        where: { active: true, OR: [{ companyId: null }, companyWhere(scope)] },
        select,
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });
      return [...rows.filter((row) => row.companyId === null), ...rows.filter((row) => row.companyId !== null)];
    },

    async find(scope, id, tx) {
      return dbOf(prisma, tx).quickMessage.findFirst({ where: companyWhere(scope, { id, active: true }), select });
    },

    async create(scope, text, tx) {
      const db = dbOf(prisma, tx);
      const last = await db.quickMessage.aggregate({ where: companyWhere(scope), _max: { sortOrder: true } });
      return db.quickMessage.create({
        data: companyData(scope, { text, sortOrder: (last._max.sortOrder ?? 0) + 1 }),
        select,
      });
    },

    async update(scope, id, changes, tx) {
      return dbOf(prisma, tx).quickMessage.update({ where: { id, companyId: scope.companyId }, data: changes, select });
    },

    async deactivate(scope, id, tx) {
      await dbOf(prisma, tx).quickMessage.updateMany({ where: companyWhere(scope, { id }), data: { active: false } });
    },
  };
}
