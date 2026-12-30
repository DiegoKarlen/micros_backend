import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Otro domicilio para un día y un sentido (tabla address_by_date, F-19, RN-27). */
export interface AddressByDateRecord {
  id: bigint;
  passengerId: bigint;
  date: string;
  direction: 'OUTBOUND' | 'RETURN';
  address: { id: bigint; shortName: string; addressLine: string };
  createdAt: Date;
}

export interface NewAddressByDate {
  passengerId: bigint;
  date: string;
  direction: 'OUTBOUND' | 'RETURN';
  addressId: bigint;
  createdBy: bigint;
  createdAt: Date;
}

export interface AddressByDateRepository {
  /** Los que no se cancelaron, de ese día en adelante, por fecha y sentido (primero la ida). */
  listFrom(scope: CompanyScope, passengerId: bigint, from: string, tx?: Tx): Promise<AddressByDateRecord[]>;
  /** Uno que no se canceló, de ese pasajero y de la empresa activa (RN-08). */
  find(scope: CompanyScope, passengerId: bigint, id: bigint, tx?: Tx): Promise<AddressByDateRecord | null>;
  create(scope: CompanyScope, change: NewAddressByDate, tx?: Tx): Promise<AddressByDateRecord>;
  cancel(scope: CompanyScope, id: bigint, at: Date, tx?: Tx): Promise<void>;
}

const select = {
  id: true,
  passengerId: true,
  date: true,
  direction: true,
  address: { select: { id: true, shortName: true, addressLine: true } },
  createdAt: true,
} as const;

type Row = Omit<AddressByDateRecord, 'date'> & { date: Date };

const toRecord = ({ date, ...row }: Row): AddressByDateRecord => ({ ...row, date: fromDbDate(date) });

export function createAddressByDateRepository(prisma: PrismaClient): AddressByDateRepository {
  // Llega a la empresa por su pasajero (RN-08).
  const own = (scope: CompanyScope, where: object) => ({ ...where, passenger: companyWhere(scope), canceledAt: null });

  return {
    async listFrom(scope, passengerId, from, tx) {
      const rows = await dbOf(prisma, tx).addressByDate.findMany({
        where: own(scope, { passengerId, date: { gte: toDbDate(from) } }),
        orderBy: [{ date: 'asc' }, { direction: 'asc' }, { id: 'asc' }],
        select,
      });
      return rows.map(toRecord);
    },

    async find(scope, passengerId, id, tx) {
      const row = await dbOf(prisma, tx).addressByDate.findFirst({ where: own(scope, { id, passengerId }), select });
      return row ? toRecord(row) : null;
    },

    async create(scope, { date, ...change }, tx) {
      const db = dbOf(prisma, tx);
      await db.passenger.findFirstOrThrow({
        where: companyWhere(scope, { id: change.passengerId }),
        select: { id: true },
      });
      return toRecord(await db.addressByDate.create({ data: { ...change, date: toDbDate(date) }, select }));
    },

    async cancel(scope, id, at, tx) {
      await dbOf(prisma, tx).addressByDate.updateMany({ where: own(scope, { id }), data: { canceledAt: at } });
    },
  };
}
