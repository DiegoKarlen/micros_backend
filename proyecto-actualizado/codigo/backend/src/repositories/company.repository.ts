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

/** Una empresa vista por el administrador del sistema (P-03). */
export interface CompanyOverview {
  company: CompanyRecord;
  /** Los que cuentan para la franja (RN-10): activados y no dados de baja. */
  activePassengers: number;
  /** Conductores activos, con la cuenta activa. */
  drivers: number;
  /** El vencimiento más viejo de un período sin pagar, AAAA-MM-DD; null si no debe ninguno. */
  oldestUnpaidDueOn: string | null;
  /** Por qué está suspendida (P-02, P-16); null si no lo está. */
  suspensionReason: SuspensionReason | null;
}

export type SuspensionReason = 'MANUAL' | 'NONPAYMENT';

/** El estado de una empresa y, si está suspendida, desde cuándo y por qué (P-02). */
export interface CompanyStatusChange {
  status: CompanyStatus;
  suspendedAt: Date | null;
  suspensionReason: SuspensionReason | null;
}

export interface CompanyRepository {
  /** Crea la empresa (P-01). */
  create(data: NewCompany, now: Date, tx?: Tx): Promise<CompanyRecord>;
  /** Cualquier empresa, por id. Solo para lo que no depende de la empresa activa (P-12). */
  findById(id: bigint): Promise<CompanyRecord | null>;
  /** La empresa activa (RN-08). */
  findCurrent(scope: CompanyScope, tx?: Tx): Promise<CompanyRecord | null>;
  /** Cambia los datos de la empresa activa (E-01). */
  updateCurrent(scope: CompanyScope, changes: CompanyChanges, tx?: Tx): Promise<CompanyRecord>;
  /** Todas las empresas, o una, con sus números (P-03). Sin empresa activa: es del administrador del sistema. */
  overviews(filter: { id?: bigint; status?: CompanyStatus }): Promise<CompanyOverview[]>;
  /** Bloquea la empresa (`SELECT … FOR UPDATE`) y devuelve su estado, o null si no existe. */
  lockStatus(
    id: bigint,
    tx: Tx,
  ): Promise<(CompanyStatusChange & { trialEndsOn: string | null; timeZone: string }) | null>;
  /** Le cambia el estado (P-02). Sin empresa activa: es del administrador del sistema. */
  setStatus(id: bigint, change: CompanyStatusChange, tx?: Tx): Promise<void>;
  /** Quienes trabajan en ella o son familia de un pasajero suyo, para cortarles el tiempo real. */
  userIds(id: bigint): Promise<bigint[]>;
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

    async overviews({ id, status }) {
      const rows = await prisma.company.findMany({
        where: { ...(id !== undefined && { id }), ...(status !== undefined && { status }) },
        select: {
          ...select,
          suspensionReason: true,
          _count: {
            select: {
              passengers: { where: { activatedAt: { not: null }, status: { not: 'INACTIVE' as const } } },
              companyMembers: {
                where: { role: 'DRIVER' as const, status: 'ACTIVE' as const, user: { status: 'ACTIVE' as const } },
              },
            },
          },
          membershipPeriods: {
            where: { status: { not: 'PAID' as const } },
            select: { dueOn: true },
            orderBy: { dueOn: 'asc' },
            take: 1,
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ _count, membershipPeriods, suspensionReason, ...row }) => ({
        company: toRecord(row),
        suspensionReason,
        activePassengers: _count.passengers,
        drivers: _count.companyMembers,
        oldestUnpaidDueOn: membershipPeriods[0] ? fromDbDate(membershipPeriods[0].dueOn) : null,
      }));
    },

    async lockStatus(id, tx) {
      const db = dbOf(prisma, tx);
      const locked = await db.$queryRaw<unknown[]>`SELECT id FROM company WHERE id = ${id} FOR UPDATE`;
      if (locked.length === 0) return null;
      const row = (await db.company.findUnique({
        where: { id },
        select: { status: true, suspendedAt: true, suspensionReason: true, trialEndsOn: true, timeZone: true },
      }))!;
      return { ...row, trialEndsOn: row.trialEndsOn ? fromDbDate(row.trialEndsOn) : null };
    },

    async setStatus(id, change, tx) {
      await dbOf(prisma, tx).company.update({ where: { id }, data: change });
    },

    async userIds(id) {
      const [members, families] = await Promise.all([
        prisma.companyMember.findMany({ where: { companyId: id, status: 'ACTIVE' }, select: { userId: true } }),
        prisma.familyMember.findMany({
          where: { deactivatedAt: null, passenger: { companyId: id, deactivatedAt: null } },
          select: { userId: true },
        }),
      ]);
      return [...new Set([...members, ...families].map((one) => one.userId))].sort((a, b) => Number(a - b));
    },

    async updateCurrent(scope, changes, tx) {
      assertCompanyScope(scope);
      const row = await dbOf(prisma, tx).company.update({ where: { id: scope.companyId }, data: changes, select });
      return toRecord(row);
    },
  };
}
