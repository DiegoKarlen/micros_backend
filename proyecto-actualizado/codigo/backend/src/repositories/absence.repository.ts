import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

export type AbsenceDirection = 'OUTBOUND' | 'RETURN' | 'BOTH';

/** No viaja hoy, mañana o un rango (tabla absence, F-11, R-11, RN-46). */
export interface AbsenceRecord {
  id: bigint;
  passengerId: bigint;
  startDate: string;
  endDate: string;
  direction: AbsenceDirection;
  source: 'FAMILY' | 'COMPANY';
  createdAt: Date;
}

export interface NewAbsence {
  passengerId: bigint;
  startDate: string;
  endDate: string;
  direction: AbsenceDirection;
  source: 'FAMILY' | 'COMPANY';
  createdBy: bigint;
  createdAt: Date;
}

export interface AbsenceRepository {
  /** Las que no se cancelaron y terminan ese día o después, de la más próxima a la más lejana. */
  listFrom(scope: CompanyScope, passengerId: bigint, from: string): Promise<AbsenceRecord[]>;
  /** Una que no se canceló, de ese pasajero y de la empresa activa (RN-08). */
  find(scope: CompanyScope, passengerId: bigint, id: bigint, tx?: Tx): Promise<AbsenceRecord | null>;
  /** Las que no se cancelaron y tocan alguno de esos días (los dos incluidos), por fecha desde (H-03). */
  listBetween(scope: CompanyScope, passengerId: bigint, from: string, to: string): Promise<AbsenceRecord[]>;
  create(scope: CompanyScope, absence: NewAbsence, tx?: Tx): Promise<AbsenceRecord>;
  setEndDate(scope: CompanyScope, id: bigint, endDate: string, tx?: Tx): Promise<void>;
  cancel(scope: CompanyScope, id: bigint, at: Date, tx?: Tx): Promise<void>;
}

const select = {
  id: true,
  passengerId: true,
  startDate: true,
  endDate: true,
  direction: true,
  source: true,
  createdAt: true,
} as const;

type Row = Omit<AbsenceRecord, 'startDate' | 'endDate'> & { startDate: Date; endDate: Date };

const toRecord = ({ startDate, endDate, ...row }: Row): AbsenceRecord => ({
  ...row,
  startDate: fromDbDate(startDate),
  endDate: fromDbDate(endDate),
});

export function createAbsenceRepository(prisma: PrismaClient): AbsenceRepository {
  // La ausencia llega a la empresa por su pasajero (RN-08).
  const own = (scope: CompanyScope, where: object) => ({ ...where, passenger: companyWhere(scope), canceledAt: null });

  return {
    async listFrom(scope, passengerId, from) {
      const rows = await prisma.absence.findMany({
        where: own(scope, { passengerId, endDate: { gte: toDbDate(from) } }),
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        select,
      });
      return rows.map(toRecord);
    },

    async listBetween(scope, passengerId, from, to) {
      const rows = await prisma.absence.findMany({
        where: own(scope, { passengerId, startDate: { lte: toDbDate(to) }, endDate: { gte: toDbDate(from) } }),
        orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
        select,
      });
      return rows.map(toRecord);
    },

    async find(scope, passengerId, id, tx) {
      const row = await dbOf(prisma, tx).absence.findFirst({ where: own(scope, { id, passengerId }), select });
      return row ? toRecord(row) : null;
    },

    async create(scope, { startDate, endDate, ...absence }, tx) {
      const db = dbOf(prisma, tx);
      await db.passenger.findFirstOrThrow({
        where: companyWhere(scope, { id: absence.passengerId }),
        select: { id: true },
      });
      const row = await db.absence.create({
        data: { ...absence, startDate: toDbDate(startDate), endDate: toDbDate(endDate) },
        select,
      });
      return toRecord(row);
    },

    async setEndDate(scope, id, endDate, tx) {
      await dbOf(prisma, tx).absence.updateMany({ where: own(scope, { id }), data: { endDate: toDbDate(endDate) } });
    },

    async cancel(scope, id, at, tx) {
      await dbOf(prisma, tx).absence.updateMany({ where: own(scope, { id }), data: { canceledAt: at } });
    },
  };
}
