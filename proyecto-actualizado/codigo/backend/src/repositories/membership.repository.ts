import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, toDbDate } from '../lib/dates';
import { companyData, companyWhere, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** Una empresa en prueba, con lo que hace falta para terminarla (P-14). */
export interface TrialCompany {
  id: bigint;
  timeZone: string;
  /** AAAA-MM-DD: el primer día sin prueba. */
  trialEndsOn: string;
  billingDay: number;
}

/** Una franja de precio (P-05, RN-11). */
export interface PriceTierRecord {
  id: bigint;
  /** En dólares, como texto para no perder decimales. */
  priceUsd: string;
}

/** Un período de membresía nuevo (doc 7, membership_period). Fechas AAAA-MM-DD. */
export interface NewMembershipPeriod {
  startsOn: string;
  endsOn: string;
  dueOn: string;
  priceTierId: bigint;
  peakPassengers: number;
  amountUsd: string;
}

export interface MembershipRepository {
  /** Las empresas en prueba cuya prueba termina `lastDay` o antes, de todas las empresas (P-14). */
  findTrialsEndingBy(lastDay: string): Promise<TrialCompany[]>;
  /** Pasa a activa la empresa si sigue en prueba. Falso si ya no lo estaba (otro servidor la pasó). */
  endTrial(scope: CompanyScope, tx?: Tx): Promise<boolean>;
  /** Los pasajeros que cuentan para la franja: activados y no dados de baja (RN-10, RN-14). */
  countActivePassengers(scope: CompanyScope, tx?: Tx): Promise<number>;
  /** La franja vigente ese día que cubre esa cantidad de pasajeros (RN-10, RN-11). */
  findPriceTier(passengers: number, on: string, tx?: Tx): Promise<PriceTierRecord | null>;
  /** La franja vigente ese día con menos pasajeros: la que paga una empresa que no llega a ninguna (17/12). */
  findLowestPriceTier(on: string, tx?: Tx): Promise<PriceTierRecord | null>;
  /** Crea el período de la empresa; si ya existe uno que empieza ese día, no hace nada. */
  createPeriod(scope: CompanyScope, period: NewMembershipPeriod, tx?: Tx): Promise<void>;
}

export function createMembershipRepository(prisma: PrismaClient): MembershipRepository {
  return {
    async findTrialsEndingBy(lastDay) {
      const rows = await prisma.company.findMany({
        where: { status: 'TRIAL', trialEndsOn: { lte: toDbDate(lastDay) } },
        select: { id: true, timeZone: true, trialEndsOn: true, billingDay: true },
        orderBy: { id: 'asc' },
      });
      // El where deja solo las que tienen fecha de fin.
      return rows.map((row) => ({ ...row, trialEndsOn: fromDbDate(row.trialEndsOn!) }));
    },

    async endTrial(scope, tx) {
      const { count } = await dbOf(prisma, tx).company.updateMany({
        where: { id: scope.companyId, status: 'TRIAL' },
        data: { status: 'ACTIVE' },
      });
      return count === 1;
    },

    countActivePassengers: (scope, tx) =>
      dbOf(prisma, tx).passenger.count({
        where: companyWhere(scope, { activatedAt: { not: null }, status: { not: 'INACTIVE' as const } }),
      }),

    async findPriceTier(passengers, on, tx) {
      const day = toDbDate(on);
      const tier = await dbOf(prisma, tx).priceTier.findFirst({
        where: {
          minPassengers: { lte: passengers },
          OR: [{ maxPassengers: null }, { maxPassengers: { gte: passengers } }],
          validFrom: { lte: day },
          AND: [{ OR: [{ validTo: null }, { validTo: { gte: day } }] }],
        },
        select: { id: true, priceUsd: true },
      });
      return tier && { id: tier.id, priceUsd: tier.priceUsd.toFixed(2) };
    },

    async findLowestPriceTier(on, tx) {
      const day = toDbDate(on);
      const tier = await dbOf(prisma, tx).priceTier.findFirst({
        where: { validFrom: { lte: day }, OR: [{ validTo: null }, { validTo: { gte: day } }] },
        select: { id: true, priceUsd: true },
        orderBy: [{ minPassengers: 'asc' }, { id: 'asc' }],
      });
      return tier && { id: tier.id, priceUsd: tier.priceUsd.toFixed(2) };
    },

    async createPeriod(scope, period, tx) {
      await dbOf(prisma, tx).membershipPeriod.createMany({
        data: [
          companyData(scope, {
            ...period,
            startsOn: toDbDate(period.startsOn),
            endsOn: toDbDate(period.endsOn),
            dueOn: toDbDate(period.dueOn),
          }),
        ],
        skipDuplicates: true,
      });
    },
  };
}
