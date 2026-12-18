import type { PrismaClient } from '../generated/prisma/client';
import { toDbDate } from '../lib/dates';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Una familia: los hermanos comparten domicilios y responsables (tabla family). */
export interface FamilyRecord {
  id: bigint;
  name: string;
}

export interface FamilyRepository {
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<FamilyRecord | null>;
  create(scope: CompanyScope, name: string, now: Date, tx?: Tx): Promise<FamilyRecord>;
  /** Si algún hermano está hoy (`today`, AAAA-MM-DD) o más adelante en un recorrido (RN-23). */
  isAssigned(scope: CompanyScope, id: bigint, today: string, tx?: Tx): Promise<boolean>;
}

const select = { id: true, name: true } as const;

export function createFamilyRepository(prisma: PrismaClient): FamilyRepository {
  return {
    findById: (scope, id, tx) => dbOf(prisma, tx).family.findFirst({ where: companyWhere(scope, { id }), select }),

    create: (scope, name, now, tx) =>
      dbOf(prisma, tx).family.create({ data: companyData(scope, { name, createdAt: now }), select }),

    async isAssigned(scope, id, today, tx) {
      const count = await dbOf(prisma, tx).routeAssignment.count({
        where: {
          deactivatedAt: null,
          OR: [{ endDate: null }, { endDate: { gte: toDbDate(today) } }],
          passenger: companyWhere(scope, { familyId: id }),
        },
      });
      return count > 0;
    },
  };
}
