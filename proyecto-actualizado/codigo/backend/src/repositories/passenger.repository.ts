import type { PrismaClient } from '../generated/prisma/client';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Lo básico de un pasajero (tabla passenger, E-04). */
export interface PassengerSummary {
  id: bigint;
  firstName: string;
  lastName: string;
  status: 'WAITING_FOR_FAMILY' | 'READY' | 'INACTIVE';
}

export interface PassengerRepository {
  /** Un pasajero de la empresa activa (RN-08). */
  findById(scope: CompanyScope, id: bigint, tx?: Tx): Promise<PassengerSummary | null>;
}

export function createPassengerRepository(prisma: PrismaClient): PassengerRepository {
  return {
    findById: (scope, id, tx) =>
      dbOf(prisma, tx).passenger.findFirst({
        where: companyWhere(scope, { id }),
        select: { id: true, firstName: true, lastName: true, status: true },
      }),
  };
}
