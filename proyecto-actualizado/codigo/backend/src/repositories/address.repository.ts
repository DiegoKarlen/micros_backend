import type { PrismaClient } from '../generated/prisma/client';
import { toDbDate } from '../lib/dates';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

export interface AddressLocation {
  addressLine: string;
  lat: number;
  lng: number;
}

/** Un domicilio activo de una familia (tabla address, E-05). */
export interface AddressRecord extends AddressLocation {
  id: bigint;
  familyId: bigint;
  shortName: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  /** El pedido que espera a la empresa (E-14): el domicilio nuevo o su ubicación nueva. */
  pendingChange: (AddressLocation & { id: bigint }) | null;
  createdAt: Date;
}

/** Un pedido pendiente, con lo que la empresa necesita para decidir (E-14). */
export interface PendingChangeRecord {
  id: bigint;
  requested: AddressLocation;
  requestedBy: { id: bigint; firstName: string; lastName: string };
  family: { id: bigint; name: string };
  address: AddressRecord;
  createdAt: Date;
}

export interface NewAddress extends AddressLocation {
  shortName: string;
  status: 'PENDING' | 'ACCEPTED';
  createdBy: bigint;
}

export interface AddressChanges extends Partial<AddressLocation> {
  shortName?: string;
  status?: 'ACCEPTED' | 'REJECTED';
  active?: boolean;
  resolvedBy?: bigint;
  resolvedAt?: Date;
}

export interface AddressRepository {
  /** Los activos de la familia, por orden de alta (E-05). */
  listByFamily(scope: CompanyScope, familyId: bigint, tx?: Tx): Promise<AddressRecord[]>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<AddressRecord | null>;
  /** La familia tiene que ser de la empresa activa (RN-08). */
  create(scope: CompanyScope, familyId: bigint, data: NewAddress, now: Date, tx?: Tx): Promise<AddressRecord>;
  update(scope: CompanyScope, id: bigint, changes: AddressChanges, tx?: Tx): Promise<AddressRecord>;
  /** Si lo usa un plan semanal, una parada o un cambio por fecha desde hoy (E-05). */
  isInUse(scope: CompanyScope, id: bigint, today: string, tx?: Tx): Promise<boolean>;
  requestChange(
    scope: CompanyScope,
    addressId: bigint,
    location: AddressLocation,
    requestedBy: bigint,
    now: Date,
    tx?: Tx,
  ): Promise<void>;
  /** Los pedidos que esperan a la empresa, del más viejo al más nuevo (E-14). */
  listPendingChanges(
    scope: CompanyScope,
    page: { page: number; pageSize: number },
  ): Promise<{ data: PendingChangeRecord[]; total: number }>;
  findPendingChange(scope: CompanyScope, id: bigint, tx?: Tx): Promise<PendingChangeRecord | null>;
  /** Lo resuelve solo si sigue pendiente: dos pedidos a la vez no lo resuelven dos veces. */
  resolveChange(
    scope: CompanyScope,
    id: bigint,
    result: { status: 'ACCEPTED' | 'REJECTED'; resolvedBy: bigint; resolvedAt: Date },
    tx?: Tx,
  ): Promise<boolean>;
}

const select = {
  id: true,
  familyId: true,
  shortName: true,
  addressLine: true,
  lat: true,
  lng: true,
  status: true,
  createdAt: true,
  addressChanges: {
    where: { status: 'PENDING' },
    select: { id: true, addressLine: true, lat: true, lng: true },
    orderBy: { id: 'desc' },
    take: 1,
  },
} as const;

const changeSelect = {
  id: true,
  addressLine: true,
  lat: true,
  lng: true,
  createdAt: true,
  requestedByUser: { select: { id: true, firstName: true, lastName: true } },
  address: { select: { ...select, family: { select: { id: true, name: true } } } },
} as const;

interface DbPoint {
  addressLine: string;
  lat: { toNumber(): number };
  lng: { toNumber(): number };
}

const point = (row: DbPoint): AddressLocation => ({
  addressLine: row.addressLine,
  lat: row.lat.toNumber(),
  lng: row.lng.toNumber(),
});

type Row = Omit<AddressRecord, 'lat' | 'lng' | 'pendingChange'> &
  DbPoint & { addressChanges: (DbPoint & { id: bigint })[] };

const toRecord = (row: Row): AddressRecord => {
  const [change] = row.addressChanges;
  return {
    id: row.id,
    familyId: row.familyId,
    shortName: row.shortName,
    ...point(row),
    status: row.status,
    pendingChange: change ? { id: change.id, ...point(change) } : null,
    createdAt: row.createdAt,
  };
};

type ChangeRow = DbPoint & {
  id: bigint;
  createdAt: Date;
  requestedByUser: PendingChangeRecord['requestedBy'];
  address: Row & { family: PendingChangeRecord['family'] };
};

const toChange = (row: ChangeRow): PendingChangeRecord => ({
  id: row.id,
  requested: point(row),
  requestedBy: row.requestedByUser,
  family: row.address.family,
  address: toRecord(row.address),
  createdAt: row.createdAt,
});

export function createAddressRepository(prisma: PrismaClient): AddressRepository {
  /** El domicilio llega a la empresa por su familia (RN-08). */
  const mine = (scope: CompanyScope) => ({ active: true, family: companyWhere(scope) });
  const pending = (scope: CompanyScope) => ({ status: 'PENDING' as const, address: mine(scope) });

  return {
    async listByFamily(scope, familyId, tx) {
      const rows = await dbOf(prisma, tx).address.findMany({
        where: { familyId, ...mine(scope) },
        select,
        orderBy: { id: 'asc' },
      });
      return rows.map(toRecord);
    },

    async findById(scope, id, tx) {
      const row = await dbOf(prisma, tx).address.findFirst({ where: { id, ...mine(scope) }, select });
      return row && toRecord(row);
    },

    async create(scope, familyId, data, now, tx) {
      const db = dbOf(prisma, tx);
      await db.family.findFirstOrThrow({ where: companyWhere(scope, { id: familyId }), select: { id: true } });
      return toRecord(await db.address.create({ data: { ...data, familyId, createdAt: now }, select }));
    },

    async update(scope, id, changes, tx) {
      return toRecord(await dbOf(prisma, tx).address.update({ where: { id, ...mine(scope) }, data: changes, select }));
    },

    async isInUse(scope, id, today, tx) {
      const count = await dbOf(prisma, tx).address.count({
        where: {
          id,
          ...mine(scope),
          OR: [
            { weeklyPlans: { some: {} } },
            { stopPassengers: { some: {} } },
            { addressByDates: { some: { canceledAt: null, date: { gte: toDbDate(today) } } } },
          ],
        },
      });
      return count > 0;
    },

    async requestChange(scope, addressId, { addressLine, lat, lng }, requestedBy, now, tx) {
      const db = dbOf(prisma, tx);
      await db.address.findFirstOrThrow({ where: { id: addressId, ...mine(scope) }, select: { id: true } });
      await db.addressChange.create({ data: { addressId, addressLine, lat, lng, requestedBy, createdAt: now } });
    },

    async listPendingChanges(scope, { page, pageSize }) {
      const where = pending(scope);
      const [rows, total] = await Promise.all([
        prisma.addressChange.findMany({
          where,
          select: changeSelect,
          orderBy: { id: 'asc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.addressChange.count({ where }),
      ]);
      return { data: rows.map(toChange), total };
    },

    async findPendingChange(scope, id, tx) {
      const row = await dbOf(prisma, tx).addressChange.findFirst({
        where: { id, ...pending(scope) },
        select: changeSelect,
      });
      return row && toChange(row);
    },

    async resolveChange(scope, id, result, tx) {
      const { count } = await dbOf(prisma, tx).addressChange.updateMany({
        where: { id, ...pending(scope) },
        data: result,
      });
      return count === 1;
    },
  };
}
