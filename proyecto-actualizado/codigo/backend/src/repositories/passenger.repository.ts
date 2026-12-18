import type { PassengerStatus } from '@micros/shared';
import type { PrismaClient } from '../generated/prisma/client';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Un pasajero de la empresa (tabla passenger, E-04), con su destino por defecto. */
export interface PassengerRecord {
  id: bigint;
  familyId: bigint;
  firstName: string;
  lastName: string;
  documentNumber: string | null;
  status: PassengerStatus;
  destination: { id: bigint; name: string };
  ridesOutbound: boolean;
  ridesReturn: boolean;
  /** Desde cuándo cuenta para la franja (RN-10). Nulo hasta que la familia confirma los datos. */
  activatedAt: Date | null;
  deactivatedAt: Date | null;
  createdAt: Date;
}

export interface PassengerData {
  firstName: string;
  lastName: string;
  destinationId: bigint;
  ridesOutbound: boolean;
  ridesReturn: boolean;
}

export type PassengerChanges = Partial<PassengerData> & {
  documentNumber?: string;
  status?: PassengerStatus;
  activatedAt?: Date | null;
  deactivatedAt?: Date | null;
};

export interface PassengerRepository {
  /** Los de la empresa, por apellido y nombre. Con `ids`, solo esos (los de una familia, RN-26). */
  list(
    scope: CompanyScope,
    filter: {
      status?: PassengerStatus | undefined;
      destinationId?: bigint | undefined;
      ids?: bigint[] | undefined;
      page: number;
      pageSize: number;
    },
  ): Promise<{ data: PassengerRecord[]; total: number }>;
  /** Los hermanos de una familia, del primero que se dio de alta al último, también los dados de baja. */
  listByFamily(scope: CompanyScope, familyId: bigint, tx?: Tx): Promise<PassengerRecord[]>;
  /** Un pasajero de la empresa activa (RN-08). */
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<PassengerRecord | null>;
  create(scope: CompanyScope, data: PassengerData & { familyId: bigint }, now: Date, tx?: Tx): Promise<PassengerRecord>;
  /** Cambia el pasajero. Si el documento ya lo tiene otro de la empresa, DOCUMENT_TAKEN (RN-20). */
  update(
    scope: CompanyScope,
    id: bigint,
    changes: PassengerChanges,
    tx?: Tx,
  ): Promise<PassengerRecord | 'DOCUMENT_TAKEN'>;
  /** Lo saca de sus recorridos y de sus paradas (E-16). Devuelve de cuántos recorridos salió. */
  leaveRoutes(scope: CompanyScope, id: bigint, now: Date, tx?: Tx): Promise<number>;
}

const select = {
  id: true,
  familyId: true,
  firstName: true,
  lastName: true,
  documentNumber: true,
  status: true,
  destination: { select: { id: true, name: true } },
  ridesOutbound: true,
  ridesReturn: true,
  activatedAt: true,
  deactivatedAt: true,
  createdAt: true,
} as const;

export function createPassengerRepository(prisma: PrismaClient): PassengerRepository {
  return {
    async list(scope, { status, destinationId, ids, page, pageSize }) {
      const where = companyWhere(scope, {
        ...(status && { status }),
        ...(destinationId !== undefined && { destinationId }),
        ...(ids && { id: { in: ids } }),
      });
      const [data, total] = await Promise.all([
        prisma.passenger.findMany({
          where,
          select,
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        prisma.passenger.count({ where }),
      ]);
      return { data, total };
    },

    listByFamily: (scope, familyId, tx) =>
      dbOf(prisma, tx).passenger.findMany({
        where: companyWhere(scope, { familyId }),
        select,
        orderBy: { id: 'asc' },
      }),

    findById: (scope, id, tx) => dbOf(prisma, tx).passenger.findFirst({ where: companyWhere(scope, { id }), select }),

    create: (scope, data, now, tx) =>
      dbOf(prisma, tx).passenger.create({ data: companyData(scope, { ...data, createdAt: now }), select }),

    async update(scope, id, changes, tx) {
      try {
        return await dbOf(prisma, tx).passenger.update({ where: companyWhere(scope, { id }), data: changes, select });
      } catch (error) {
        // El índice único (company_id, document_number) rechaza un documento repetido (RN-20).
        if ((error as { code?: string }).code === 'P2002') return 'DOCUMENT_TAKEN';
        throw error;
      }
    },

    async leaveRoutes(scope, id, now, tx) {
      const db = dbOf(prisma, tx);
      const passenger = companyWhere(scope, { id });
      const { count } = await db.routeAssignment.updateMany({
        where: { passenger, deactivatedAt: null },
        data: { deactivatedAt: now },
      });
      await db.stopPassenger.deleteMany({ where: { passenger } });
      return count;
    },
  };
}
