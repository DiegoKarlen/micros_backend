import type { CompanyStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';
import { changeLogData } from './change-log.repository';
import { assertCompanyScope, type CompanyScope } from './company-scope';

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
  /**
   * En una transacción: crea la empresa, deja a quien la registra como su primer administrador
   * y con ella como empresa activa, y registra el alta (RN-01, RN-71).
   */
  register(data: NewCompany, adminUserId: bigint, now: Date): Promise<CompanyRecord>;
  /** Cualquier empresa, por id. Solo para lo que no depende de la empresa activa (P-12). */
  findById(id: bigint): Promise<CompanyRecord | null>;
  /** La empresa activa (RN-08). */
  findCurrent(scope: CompanyScope): Promise<CompanyRecord | null>;
  /** Cambia sus datos y registra el antes y el después (E-01, RN-71). */
  updateCurrent(scope: CompanyScope, changes: CompanyChanges, actorId: bigint, now: Date): Promise<CompanyRecord>;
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
    async register(data, adminUserId, now) {
      const company = await prisma.$transaction(async (tx) => {
        const created = await tx.company.create({
          data: { ...data, trialEndsOn: toDbDate(data.trialEndsOn), createdAt: now },
          select,
        });
        await tx.companyMember.create({
          data: { userId: adminUserId, companyId: created.id, role: 'ADMIN', createdAt: now },
        });
        await tx.user.update({ where: { id: adminUserId }, data: { activeCompanyId: created.id } });
        await tx.changeLog.create({
          data: changeLogData(
            {
              companyId: created.id,
              userId: adminUserId,
              entity: 'company',
              entityId: created.id,
              action: 'CREATE',
              after: data as unknown as Record<string, unknown>,
            },
            now,
          ),
        });
        return created;
      });
      return toRecord(company);
    },

    async findById(id) {
      const row = await prisma.company.findUnique({ where: { id }, select });
      return row ? toRecord(row) : null;
    },

    async findCurrent(scope) {
      assertCompanyScope(scope);
      const row = await prisma.company.findUnique({ where: { id: scope.companyId }, select });
      return row ? toRecord(row) : null;
    },

    async updateCurrent(scope, changes, actorId, now) {
      assertCompanyScope(scope);
      const row = await prisma.$transaction(async (tx) => {
        const before = await tx.company.findUniqueOrThrow({ where: { id: scope.companyId }, select });
        const after = await tx.company.update({ where: { id: scope.companyId }, data: changes, select });
        const keys = Object.keys(changes) as (keyof CompanyChanges)[];
        await tx.changeLog.create({
          data: changeLogData(
            {
              companyId: scope.companyId,
              userId: actorId,
              entity: 'company',
              entityId: scope.companyId,
              action: 'UPDATE',
              before: Object.fromEntries(keys.map((key) => [key, before[key]])),
              after: Object.fromEntries(keys.map((key) => [key, after[key]])),
            },
            now,
          ),
        });
        return after;
      });
      return toRecord(row);
    },
  };
}
