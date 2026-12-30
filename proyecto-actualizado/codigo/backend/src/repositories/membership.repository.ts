import type { Prisma, PrismaClient } from '../generated/prisma/client';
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
  minPassengers: number;
  /** Null: sin tope. */
  maxPassengers: number | null;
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

export type MembershipStatus = 'IN_PROGRESS' | 'UNPAID' | 'PAID';

/** Un mes de membresía con su empresa, su franja y su pago (P-07). Fechas AAAA-MM-DD. */
export interface MembershipMonthRecord {
  id: bigint;
  company: { id: bigint; name: string };
  startsOn: string;
  endsOn: string;
  dueOn: string;
  peakPassengers: number;
  priceTier: { id: bigint; minPassengers: number; maxPassengers: number | null };
  amountUsd: string;
  status: MembershipStatus;
  payment: {
    method: 'MANUAL' | 'ONLINE';
    paidOn: string;
    reference: string | null;
    recordedBy: { id: bigint; firstName: string; lastName: string };
  } | null;
}

/** El pago de un mes, registrado a mano (P-18, RN-12). */
export interface NewMembershipPayment {
  paidOn: string;
  reference: string | null;
  recordedBy: bigint;
}

/** El período en curso, para subirlo de franja (RN-10). */
export interface CurrentPeriod {
  id: bigint;
  status: MembershipStatus;
  peakPassengers: number;
  priceTierId: bigint;
  /** El tope de su franja. Null: sin tope. */
  maxPassengers: number | null;
}

export interface PeriodRaise {
  peakPassengers: number;
  priceTierId?: bigint;
  amountUsd?: string;
}

export interface MembershipRepository {
  /**
   * Los meses de todas las empresas, o de una, del más nuevo al más viejo (y por empresa). `startsFrom` y
   * `startsTo` filtran el día en que empieza, los dos incluidos (P-07).
   */
  months(filter: {
    companyId?: bigint;
    startsFrom?: string;
    startsTo?: string;
    status?: MembershipStatus;
  }): Promise<MembershipMonthRecord[]>;
  /** Un mes de cualquier empresa, o null. */
  findMonth(id: bigint, tx?: Tx): Promise<MembershipMonthRecord | null>;
  /**
   * Lo marca pagado y guarda el pago (manual), si todavía no estaba pagado. Falso si ya lo estaba: dos
   * pagos a la vez no lo pagan dos veces.
   */
  recordPayment(id: bigint, payment: NewMembershipPayment, tx?: Tx): Promise<boolean>;
  /** Si la empresa debe algún mes: sin pagar y con el vencimiento `today` o antes. */
  owes(companyId: bigint, today: string, tx?: Tx): Promise<boolean>;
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
  /**
   * El período en curso de la empresa ese día (lo bloquea con `SELECT … FOR UPDATE`: dos altas a la vez
   * cuentan una después de la otra), con el tope de su franja; o null.
   */
  lockCurrentPeriod(scope: CompanyScope, today: string, tx: Tx): Promise<CurrentPeriod | null>;
  /** Le sube los pasajeros y, si cambia de franja, la franja y el monto (RN-10). */
  raisePeriod(id: bigint, change: PeriodRaise, tx: Tx): Promise<void>;
  /** Crea el período de la empresa; si ya existe uno que empieza ese día, no hace nada. */
  createPeriod(scope: CompanyScope, period: NewMembershipPeriod, tx?: Tx): Promise<void>;
}

const tierSelect = { id: true, minPassengers: true, maxPassengers: true, priceUsd: true } as const;

const monthSelect = {
  id: true,
  startsOn: true,
  endsOn: true,
  dueOn: true,
  peakPassengers: true,
  amountUsd: true,
  status: true,
  company: { select: { id: true, name: true } },
  priceTier: { select: { id: true, minPassengers: true, maxPassengers: true } },
  membershipPayments: {
    select: {
      method: true,
      paidOn: true,
      reference: true,
      recordedByUser: { select: { id: true, firstName: true, lastName: true } },
    },
    orderBy: { id: 'desc' },
    take: 1,
  },
} as const;

type MonthRow = Prisma.MembershipPeriodGetPayload<{ select: typeof monthSelect }>;

const toMonth = ({
  membershipPayments,
  startsOn,
  endsOn,
  dueOn,
  amountUsd,
  ...row
}: MonthRow): MembershipMonthRecord => {
  const payment = membershipPayments[0];
  return {
    ...row,
    startsOn: fromDbDate(startsOn),
    endsOn: fromDbDate(endsOn),
    dueOn: fromDbDate(dueOn),
    amountUsd: amountUsd.toFixed(2),
    payment: payment
      ? {
          method: payment.method,
          paidOn: fromDbDate(payment.paidOn),
          reference: payment.reference,
          recordedBy: payment.recordedByUser,
        }
      : null,
  };
};

export function createMembershipRepository(prisma: PrismaClient): MembershipRepository {
  return {
    async months({ companyId, startsFrom, startsTo, status }) {
      const rows = await prisma.membershipPeriod.findMany({
        where: {
          ...(companyId !== undefined && { companyId }),
          ...(status !== undefined && { status }),
          startsOn: {
            ...(startsFrom !== undefined && { gte: toDbDate(startsFrom) }),
            ...(startsTo !== undefined && { lte: toDbDate(startsTo) }),
          },
        },
        select: monthSelect,
        orderBy: [{ startsOn: 'desc' }, { company: { name: 'asc' } }, { id: 'asc' }],
      });
      return rows.map(toMonth);
    },

    async findMonth(id, tx) {
      const row = await dbOf(prisma, tx).membershipPeriod.findUnique({ where: { id }, select: monthSelect });
      return row && toMonth(row);
    },

    async recordPayment(id, { paidOn, reference, recordedBy }, tx) {
      const db = dbOf(prisma, tx);
      const { count } = await db.membershipPeriod.updateMany({
        where: { id, status: { not: 'PAID' } },
        data: { status: 'PAID' },
      });
      if (count === 0) return false;
      await db.membershipPayment.create({
        data: { membershipPeriodId: id, method: 'MANUAL', paidOn: toDbDate(paidOn), reference, recordedBy },
      });
      return true;
    },

    async owes(companyId, today, tx) {
      const owed = await dbOf(prisma, tx).membershipPeriod.count({
        where: { companyId, status: { not: 'PAID' }, dueOn: { lte: toDbDate(today) } },
      });
      return owed > 0;
    },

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
        select: tierSelect,
      });
      return tier && { ...tier, priceUsd: tier.priceUsd.toFixed(2) };
    },

    async findLowestPriceTier(on, tx) {
      const day = toDbDate(on);
      const tier = await dbOf(prisma, tx).priceTier.findFirst({
        where: { validFrom: { lte: day }, OR: [{ validTo: null }, { validTo: { gte: day } }] },
        select: tierSelect,
        orderBy: [{ minPassengers: 'asc' }, { id: 'asc' }],
      });
      return tier && { ...tier, priceUsd: tier.priceUsd.toFixed(2) };
    },

    async lockCurrentPeriod(scope, today, tx) {
      const db = dbOf(prisma, tx);
      const day = toDbDate(today);
      const locked = await db.$queryRaw<{ id: bigint }[]>`
        SELECT id FROM membership_period
        WHERE company_id = ${scope.companyId} AND starts_on <= ${day} AND ends_on >= ${day}
        FOR UPDATE`;
      if (locked.length === 0) return null;
      const row = (await db.membershipPeriod.findUnique({
        where: { id: locked[0]!.id },
        select: {
          id: true,
          status: true,
          peakPassengers: true,
          priceTierId: true,
          priceTier: { select: { maxPassengers: true } },
        },
      }))!;
      const { priceTier, ...period } = row;
      return { ...period, maxPassengers: priceTier.maxPassengers };
    },

    async raisePeriod(id, change, tx) {
      await dbOf(prisma, tx).membershipPeriod.update({ where: { id }, data: change });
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
