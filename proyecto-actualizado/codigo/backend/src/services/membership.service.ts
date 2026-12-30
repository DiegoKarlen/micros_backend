import type {
  AdminMembershipListQuery,
  MembershipMonth,
  MembershipMonthList,
  MembershipPlan,
  RecordMembershipPaymentRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, messages, notFound } from '../lib/errors';
import type { CompanyRepository } from '../repositories/company.repository';
import { addDays, dateInZone, daysBetween, firstDueDateFrom, nextDueDate } from '../lib/dates';
import type { Logger } from '../lib/logger';
import type { CompanyScope } from '../repositories/company-scope';
import type { MembershipMonthRecord, MembershipRepository } from '../repositories/membership.repository';
import type { MessageRepository } from '../repositories/message.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import type { NotificationService } from './notification.service';
import { companyScopeOf, type Access } from './permission.service';

export const membershipMessages = {
  alreadyPaid: 'Ese mes ya está pagado.',
  futurePayment: 'El pago no puede ser de un día que todavía no llegó.',
  upgradeTitle: 'Subiste de franja',
  upgradeBody: (passengers: number, amountUsd: string) =>
    `Ahora tenés ${passengers} pasajeros activos. Este mes pagás US$ ${amountUsd}.`,
} as const;

/** Una empresa que subió de franja al activar un pasajero (RN-10), para avisarle (P-17). */
export interface TierUpgrade {
  periodId: bigint;
  passengers: number;
  amountUsd: string;
}

const tierDto = (tier: { id: bigint; minPassengers: number; maxPassengers: number | null }) => ({
  id: tier.id.toString(),
  minPassengers: tier.minPassengers,
  maxPassengers: tier.maxPassengers,
});

const toDto = ({ id, company, priceTier, payment, ...month }: MembershipMonthRecord): MembershipMonth => ({
  ...month,
  id: id.toString(),
  company: { ...company, id: company.id.toString() },
  priceTier: { ...priceTier, id: priceTier.id.toString() },
  payment: payment && { ...payment, recordedBy: { ...payment.recordedBy, id: payment.recordedBy.id.toString() } },
});

/** Qué hizo una corrida del fin de la prueba. */
export interface EndTrialsResult {
  /** Empresas que pasaron a activas. */
  activated: number;
  /** De esas, las que quedaron sin su primer período porque ninguna franja cubre sus pasajeros. */
  withoutPeriod: number;
}

/**
 * MembershipService (doc 8): por ahora, el fin de la prueba (P-14). Lo corre cada hora la tarea
 * `endTrialsJob`. Se puede correr dos veces (o en dos servidores a la vez): la segunda no encuentra nada.
 */
export interface MembershipService {
  /**
   * Pasa a activa cada empresa cuya prueba terminó (P-14) y le crea su primer período de membresía,
   * que empieza y vence (se paga por adelantado) el primer día de vencimiento desde el fin de la
   * prueba (D-42). Desde ahí sigue el proceso de pago de cualquier empresa (P-15, P-16).
   */
  endTrials(): Promise<EndTrialsResult>;
  /** Los meses de todas las empresas, por mes en que empiezan y por estado (P-07). */
  listForSystemAdmin(query: AdminMembershipListQuery): Promise<MembershipMonthList>;
  /** Los meses de la empresa activa, del más nuevo al más viejo (P-07). */
  months(access: Access): Promise<MembershipMonthList>;
  /**
   * Registra a mano el pago de un mes (P-18, RN-12). Un mes ya pagado responde 409. Si la empresa estaba
   * suspendida por falta de pago y ya no debe nada, se reactiva en el momento (P-16, D-56); suspendida a
   * mano, no.
   */
  recordPayment(access: Access, id: bigint, input: RecordMembershipPaymentRequest): Promise<MembershipMonth>;
  /** «Tu plan» de la empresa activa (P-17). */
  plan(access: Access): Promise<MembershipPlan>;
  /**
   * Lo llama quien activa un pasajero, en su transacción (RN-10): cuenta los activos y, si pasan los del
   * período en curso, se los sube; si además pasan el tope de su franja, le pone la franja que los cubre
   * y su monto. Un período ya pagado no se toca. Devuelve el cambio de franja, para avisar con
   * `announceUpgrade` cuando terminó la transacción.
   */
  recount(scope: CompanyScope, tx: Tx): Promise<TierUpgrade | null>;
  /** Avisa a los administradores de la empresa que subió de franja, con el monto nuevo (P-17). */
  announceUpgrade(scope: CompanyScope, upgrade: TierUpgrade | null): Promise<void>;
}

export function createMembershipService(deps: {
  membership: MembershipRepository;
  companies: CompanyRepository;
  messages: MessageRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  notifications: NotificationService;
  clock: Clock;
  logger: Logger;
}): MembershipService {
  const { membership, companies, messages: people, transactions, changeLog, notifications, clock, logger } = deps;

  return {
    async endTrials() {
      const now = clock();
      // Ninguna zona horaria va más de un día adelantada de UTC: se piden hasta mañana en UTC y
      // después se mira cada empresa en su zona (RNF-19).
      const candidates = await membership.findTrialsEndingBy(addDays(dateInZone(now, 'UTC'), 1));
      const result: EndTrialsResult = { activated: 0, withoutPeriod: 0 };
      for (const company of candidates) {
        // trial_ends_on es el primer día sin prueba, en el día de la empresa.
        if (company.trialEndsOn > dateInZone(now, company.timeZone)) continue;
        const scope = { companyId: company.id };
        await transactions.run(async (tx) => {
          if (!(await membership.endTrial(scope, tx))) return;
          result.activated++;
          // Lo hizo el sistema solo: sin usuario, la API lo muestra como «Sistema» (E-09, 17/12).
          await changeLog.record(
            {
              companyId: company.id,
              userId: null,
              entity: 'company',
              entityId: company.id,
              action: 'UPDATE',
              before: { status: 'TRIAL' },
              after: { status: 'ACTIVE' },
            },
            tx,
          );
          const startsOn = firstDueDateFrom(company.trialEndsOn, company.billingDay);
          const passengers = await membership.countActivePassengers(scope, tx);
          // Sin pasajeros (o menos que la primera franja) paga la franja más baja (17/12).
          const tier =
            (await membership.findPriceTier(passengers, startsOn, tx)) ??
            (await membership.findLowestPriceTier(startsOn, tx));
          if (!tier) {
            // No hay ninguna franja vigente: la empresa igual sale de la prueba; el período se carga cuando haya una.
            result.withoutPeriod++;
            logger.error(
              { companyId: company.id.toString(), passengers, startsOn },
              'no price tier for the first membership period',
            );
            return;
          }
          await membership.createPeriod(
            scope,
            {
              startsOn,
              endsOn: addDays(nextDueDate(startsOn, company.billingDay), -1),
              dueOn: startsOn,
              priceTierId: tier.id,
              peakPassengers: passengers,
              amountUsd: tier.priceUsd,
            },
            tx,
          );
        });
      }
      logger.info(result, 'trials ended');
      return result;
    },

    async listForSystemAdmin({ month, status }) {
      const range = month && { startsFrom: `${month}-01`, startsTo: addDays(nextDueDate(`${month}-01`, 1), -1) };
      return { data: (await membership.months({ ...range, status })).map(toDto) };
    },

    async months(access) {
      return { data: (await membership.months({ companyId: companyScopeOf(access).companyId })).map(toDto) };
    },

    async recordPayment(access, id, input) {
      const now = clock();
      await transactions.run(async (tx) => {
        const month = await membership.findMonth(id, tx);
        if (!month) throw notFound();
        // Bloquea la empresa: dos pagos a la vez ven lo que dejó el otro antes de reactivarla.
        const companyId = month.company.id;
        const company = (await companies.lockStatus(companyId, tx))!;
        const today = dateInZone(now, company.timeZone);
        const paidOn = input.paidOn ?? today;
        if (paidOn > today) {
          const message = membershipMessages.futurePayment;
          throw new AppError(400, 'VALIDATION_ERROR', messages.validation, { paidOn: message });
        }
        const reference = input.reference || null;
        if (!(await membership.recordPayment(id, { paidOn, reference, recordedBy: access.userId }, tx))) {
          throw new AppError(409, 'MEMBERSHIP_ALREADY_PAID', membershipMessages.alreadyPaid);
        }
        const entry = { companyId, userId: access.userId, action: 'UPDATE' as const };
        await changeLog.record(
          {
            ...entry,
            entity: 'membership_period',
            entityId: id,
            before: { status: month.status },
            after: { status: 'PAID', paidOn, reference },
          },
          tx,
        );
        const reactivates =
          company.status === 'SUSPENDED' &&
          company.suspensionReason === 'NONPAYMENT' &&
          !(await membership.owes(companyId, today, tx));
        if (reactivates) {
          await companies.setStatus(companyId, { status: 'ACTIVE', suspendedAt: null, suspensionReason: null }, tx);
          await changeLog.record(
            {
              ...entry,
              entity: 'company',
              entityId: companyId,
              before: { status: 'SUSPENDED', suspensionReason: 'NONPAYMENT' },
              after: { status: 'ACTIVE', suspensionReason: null },
            },
            tx,
          );
        }
      });
      return toDto((await membership.findMonth(id))!);
    },

    async plan(access) {
      const scope = companyScopeOf(access);
      const company = (await companies.findCurrent(scope))!;
      const today = dateInZone(clock(), company.timeZone);
      const activePassengers = await membership.countActivePassengers(scope);
      const months = await membership.months({ companyId: scope.companyId });
      const current = months.find((one) => one.startsOn <= today && one.endsOn >= today) ?? null;
      const unpaid = months.filter((one) => one.status !== 'PAID' && one.dueOn <= today).at(-1);
      const inTrial = company.status === 'TRIAL';
      const estimate = current
        ? null
        : ((await membership.findPriceTier(activePassengers, today)) ?? (await membership.findLowestPriceTier(today)));
      const tier = current?.priceTier ?? estimate;
      const following = current
        ? addDays(current.endsOn, 1)
        : company.trialEndsOn && firstDueDateFrom(company.trialEndsOn, company.billingDay);
      return {
        status: company.status,
        activePassengers,
        priceTier: tier && tierDto(tier),
        amountUsd: current?.amountUsd ?? estimate?.priceUsd ?? null,
        trialEndsOn: inTrial ? company.trialEndsOn : null,
        trialDaysLeft: inTrial && company.trialEndsOn ? Math.max(0, daysBetween(today, company.trialEndsOn)) : null,
        nextDueOn: unpaid?.dueOn ?? following,
        overdue: unpaid !== undefined && unpaid.dueOn < today,
        currentMonth: current && {
          id: current.id.toString(),
          startsOn: current.startsOn,
          endsOn: current.endsOn,
          status: current.status,
        },
      };
    },

    async recount(scope, tx) {
      const company = (await companies.findCurrent(scope, tx))!;
      const today = dateInZone(clock(), company.timeZone);
      const period = await membership.lockCurrentPeriod(scope, today, tx);
      // En la prueba no hay período; uno pagado queda como se pagó.
      if (!period || period.status === 'PAID') return null;
      const passengers = await membership.countActivePassengers(scope, tx);
      // Dentro del período la franja no baja (RN-10).
      if (passengers <= period.peakPassengers) return null;
      const covered = period.maxPassengers === null || passengers <= period.maxPassengers;
      const tier = covered ? null : await membership.findPriceTier(passengers, today, tx);
      if (!tier) {
        await membership.raisePeriod(period.id, { peakPassengers: passengers }, tx);
        return null;
      }
      await membership.raisePeriod(
        period.id,
        { peakPassengers: passengers, priceTierId: tier.id, amountUsd: tier.priceUsd },
        tx,
      );
      await changeLog.record(
        {
          companyId: scope.companyId,
          userId: null,
          entity: 'membership_period',
          entityId: period.id,
          action: 'UPDATE',
          before: { priceTierId: period.priceTierId.toString() },
          after: { priceTierId: tier.id.toString(), peakPassengers: passengers, amountUsd: tier.priceUsd },
        },
        tx,
      );
      return { periodId: period.id, passengers, amountUsd: tier.priceUsd };
    },

    async announceUpgrade(scope, upgrade) {
      if (!upgrade) return;
      await notifications.notify(scope, {
        type: 'MEMBERSHIP',
        userIds: await people.admins(scope),
        title: membershipMessages.upgradeTitle,
        body: membershipMessages.upgradeBody(upgrade.passengers, upgrade.amountUsd),
        data: { membershipPeriodId: upgrade.periodId.toString() },
      });
    },
  };
}
