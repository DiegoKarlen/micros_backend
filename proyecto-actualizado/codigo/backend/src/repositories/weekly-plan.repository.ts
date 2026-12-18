import type { PrismaClient } from '../generated/prisma/client';
import { companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Un día y sentido del plan semanal (tabla weekly_plan, R-09, RN-24). */
export interface WeeklyPlanEntry {
  weekday: number;
  direction: 'OUTBOUND' | 'RETURN';
  address: { id: bigint; shortName: string };
  destination: { id: bigint; name: string };
}

export interface NewWeeklyPlanEntry {
  weekday: number;
  direction: 'OUTBOUND' | 'RETURN';
  addressId: bigint;
  destinationId: bigint;
}

export interface WeeklyPlanRepository {
  /** De lunes a domingo, la ida antes que la vuelta. */
  list(scope: CompanyScope, passengerId: bigint, tx?: Tx): Promise<WeeklyPlanEntry[]>;
  /** Reemplaza el plan entero. El pasajero tiene que ser de la empresa activa (RN-08). */
  replace(scope: CompanyScope, passengerId: bigint, entries: NewWeeklyPlanEntry[], tx?: Tx): Promise<void>;
}

export function createWeeklyPlanRepository(prisma: PrismaClient): WeeklyPlanRepository {
  return {
    list: (scope, passengerId, tx) =>
      dbOf(prisma, tx).weeklyPlan.findMany({
        where: { passenger: companyWhere(scope, { id: passengerId }) },
        select: {
          weekday: true,
          direction: true,
          address: { select: { id: true, shortName: true } },
          destination: { select: { id: true, name: true } },
        },
        orderBy: [{ weekday: 'asc' }, { direction: 'asc' }],
      }),

    async replace(scope, passengerId, entries, tx) {
      const db = dbOf(prisma, tx);
      await db.passenger.findFirstOrThrow({ where: companyWhere(scope, { id: passengerId }), select: { id: true } });
      await db.weeklyPlan.deleteMany({ where: { passengerId } });
      await db.weeklyPlan.createMany({ data: entries.map((entry) => ({ ...entry, passengerId })) });
    },
  };
}
