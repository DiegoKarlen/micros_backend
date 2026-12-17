import type { PrismaClient } from '../generated/prisma/client';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Un destino de la empresa: escuela o club, elegido en el mapa (R-14). */
export interface DestinationRecord {
  id: bigint;
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
  active: boolean;
  createdAt: Date;
}

export interface DestinationData {
  name: string;
  addressLine: string;
  lat: number;
  lng: number;
}

export type DestinationChanges = Partial<DestinationData> & { active?: boolean };

export interface DestinationRepository {
  /** Los destinos de la empresa por nombre; `search` busca parte del nombre (R-14). */
  list(
    scope: CompanyScope,
    filter: { search?: string | undefined; active?: boolean | undefined; page: number; pageSize: number },
  ): Promise<{ data: DestinationRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<DestinationRecord | null>;
  create(scope: CompanyScope, data: DestinationData, now: Date, tx?: Tx): Promise<DestinationRecord>;
  update(scope: CompanyScope, id: bigint, changes: DestinationChanges, tx?: Tx): Promise<DestinationRecord>;
}

const select = {
  id: true,
  name: true,
  addressLine: true,
  lat: true,
  lng: true,
  active: true,
  createdAt: true,
} as const;

type Row = Omit<DestinationRecord, 'lat' | 'lng'> & { lat: { toNumber(): number }; lng: { toNumber(): number } };

const toRecord = (row: Row): DestinationRecord => ({ ...row, lat: row.lat.toNumber(), lng: row.lng.toNumber() });

export function createDestinationRepository(prisma: PrismaClient): DestinationRepository {
  return {
    async list(scope, { search, active, page, pageSize }) {
      // La colación de MySQL compara sin mayúsculas ni tildes.
      const where = companyWhere(scope, {
        ...(search && { name: { contains: search } }),
        ...(active !== undefined && { active }),
      });
      const [rows, total] = await Promise.all([
        prisma.destination.findMany({
          where,
          select,
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.destination.count({ where }),
      ]);
      return { data: rows.map(toRecord), total };
    },

    async findById(scope, id, tx) {
      const row = await dbOf(prisma, tx).destination.findFirst({ where: companyWhere(scope, { id }), select });
      return row && toRecord(row);
    },

    async create(scope, data, now, tx) {
      return toRecord(
        await dbOf(prisma, tx).destination.create({ data: companyData(scope, { ...data, createdAt: now }), select }),
      );
    },

    async update(scope, id, changes, tx) {
      return toRecord(
        await dbOf(prisma, tx).destination.update({ where: companyWhere(scope, { id }), data: changes, select }),
      );
    },
  };
}
