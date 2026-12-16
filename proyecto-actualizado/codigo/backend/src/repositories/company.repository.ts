import type { CompanyStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';
import { assertCompanyScope, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

export interface CompanyRecord {
  id: bigint;
  name: string;
  country: string;
  timeZone: string;
  taxId: string | null;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  status: CompanyStatus;
  /** AAAA-MM-DD */
  trialEndsOn: string | null;
  billingDay: number;
  createdAt: Date;
}

export interface NewCompany {
  name: string;
  country: string;
  timeZone: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  status: CompanyStatus;
  trialEndsOn: string;
  billingDay: number;
}

export type CompanyChanges = Partial<
  Pick<CompanyRecord, 'name' | 'country' | 'timeZone' | 'contactName' | 'contactPhone' | 'contactEmail'>
>;

export interface CompanyRepository {
  /** Crea la empresa (P-01). */
  create(data: NewCompany, now: Date, tx?: Tx): Promise<CompanyRecord>;
  /** Cualquier empresa, por id. Solo para lo que no depende de la empresa activa (P-12). */
  findById(id: bigint): Promise<CompanyRecord | null>;
  /** La empresa activa (RN-08). */
  findCurrent(scope: CompanyScope, tx?: Tx): Promise<CompanyRecord | null>;
  /** Cambia los datos de la empresa activa (E-01). */
  updateCurrent(scope: CompanyScope, changes: CompanyChanges, tx?: Tx): Promise<CompanyRecord>;
}

const select = {
  id: true,
  name: true,
  country: true,
  timeZone: true,
  taxId: true,
  contactName: true,
  contactPhone: true,
  contactEmail: true,
  status: true,
  trialEndsOn: true,
  billingDay: true,
  createdAt: true,
} as const;

type Row = Omit<CompanyRecord, 'trialEndsOn'> & { trialEndsOn: Date | null };

const toRecord = (row: Row): CompanyRecord => ({
  ...row,
  trialEndsOn: row.trialEndsOn ? fromDbDate(row.trialEndsOn) : null,
});

export function createCompanyRepository(prisma: PrismaClient): CompanyRepository {
  return {
    async create(data, now, tx) {
      const row = await dbOf(prisma, tx).company.create({
        data: { ...data, trialEndsOn: toDbDate(data.trialEndsOn), createdAt: now },
        select,
      });
      return toRecord(row);
    },

    async findById(id) {
      const row = await prisma.company.findUnique({ where: { id }, select });
      return row ? toRecord(row) : null;
    },

    async findCurrent(scope, tx) {
      assertCompanyScope(scope);
      const row = await dbOf(prisma, tx).company.findUnique({ where: { id: scope.companyId }, select });
      return row ? toRecord(row) : null;
    },

    async updateCurrent(scope, changes, tx) {
      assertCompanyScope(scope);
      const row = await dbOf(prisma, tx).company.update({ where: { id: scope.companyId }, data: changes, select });
      return toRecord(row);
    },
  };
}
