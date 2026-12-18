import type { PrismaClient } from '../generated/prisma/client';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Un vehículo de la empresa (E-03), con su conductor habitual. */
export interface VehicleRecord {
  id: bigint;
  licensePlate: string;
  seats: number;
  regularDriver: { id: bigint; firstName: string; lastName: string } | null;
  active: boolean;
  createdAt: Date;
}

export interface VehicleData {
  licensePlate: string;
  seats: number;
  regularDriverId: bigint | null;
}

export type VehicleChanges = Partial<VehicleData> & { active?: boolean };

export interface VehicleRepository {
  /** Los vehículos de la empresa, por matrícula (E-03). */
  list(
    scope: CompanyScope,
    filter: { active?: boolean | undefined; page: number; pageSize: number },
  ): Promise<{ data: VehicleRecord[]; total: number }>;
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<VehicleRecord | null>;
  /** Crea el vehículo. Si la matrícula ya está en la empresa, PLATE_TAKEN. */
  create(scope: CompanyScope, data: VehicleData, now: Date, tx?: Tx): Promise<VehicleRecord | 'PLATE_TAKEN'>;
  /** Cambia el vehículo. Si la matrícula nueva ya está en la empresa, PLATE_TAKEN. */
  update(scope: CompanyScope, id: bigint, changes: VehicleChanges, tx?: Tx): Promise<VehicleRecord | 'PLATE_TAKEN'>;
  /** Si la persona es conductor activo de la empresa, con la cuenta activa (E-03). */
  isActiveDriver(scope: CompanyScope, userId: bigint, tx?: Tx): Promise<boolean>;
}

const select = {
  id: true,
  licensePlate: true,
  seats: true,
  active: true,
  createdAt: true,
  regularDriver: { select: { id: true, firstName: true, lastName: true } },
} as const;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

/** Una matrícula repetida en la empresa la rechaza el índice único (company_id, license_plate). */
async function plateTaken<T>(work: () => Promise<T>): Promise<T | 'PLATE_TAKEN'> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) return 'PLATE_TAKEN';
    throw error;
  }
}

export function createVehicleRepository(prisma: PrismaClient): VehicleRepository {
  return {
    async list(scope, { active, page, pageSize }) {
      const where = companyWhere(scope, active === undefined ? {} : { active });
      const [data, total] = await Promise.all([
        prisma.vehicle.findMany({
          where,
          select,
          orderBy: [{ licensePlate: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.vehicle.count({ where }),
      ]);
      return { data, total };
    },

    findById: (scope, id, tx) => dbOf(prisma, tx).vehicle.findFirst({ where: companyWhere(scope, { id }), select }),

    create: (scope, data, now, tx) =>
      plateTaken(() =>
        dbOf(prisma, tx).vehicle.create({ data: companyData(scope, { ...data, createdAt: now }), select }),
      ),

    update: (scope, id, changes, tx) =>
      plateTaken(() => dbOf(prisma, tx).vehicle.update({ where: companyWhere(scope, { id }), data: changes, select })),

    async isActiveDriver(scope, userId, tx) {
      const count = await dbOf(prisma, tx).companyMember.count({
        where: companyWhere(scope, {
          userId,
          role: 'DRIVER' as const,
          status: 'ACTIVE' as const,
          user: { status: 'ACTIVE' as const },
        }),
      });
      return count > 0;
    },
  };
}
