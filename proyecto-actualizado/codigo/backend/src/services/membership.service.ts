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
import { addDays, dateInZone, daysBetween, firstDueDateFrom, nextDueDate, timeInZone } from '../lib/dates';
import type { Logger } from '../lib/logger';
import type { Realtime } from '../lib/realtime';
import type { CompanyScope } from '../repositories/company-scope';
import type { MembershipMonthRecord, MembershipRepository } from '../repositories/membership.repository';
import type { MessageRepository } from '../repositories/message.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import type { NotificationService } from './notification.service';
import type { ParameterService } from './parameter.service';
import { companyScopeOf, type Access } from './permission.service';

/** «22/01» de «2027-01-22». */
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export const membershipMessages = {
  alreadyPaid: 'Ese mes ya está pagado.',
  futurePayment: 'El pago no puede ser de un día que todavía no llegó.',
  upgradeTitle: 'Subiste de franja',
  upgradeBody: (passengers: number, amountUsd: string) =>
    `Ahora tenés ${passengers} pasajeros activos. Este mes pagás US$ ${amountUsd}.`,
  /** Subió en un mes ya pagado: la franja nueva se paga desde el mes siguiente (D-57). */
  upgradeNextMonthBody: (passengers: number, amountUsd: string) =>
    `Ahora tenés ${passengers} pasajeros activos. Este mes ya está pagado; desde el próximo pagás US$ ${amountUsd}.`,
  beforeTitle: (dueOn: string) => `Tu membresía vence el ${dayMonth(dueOn)}`,
  beforeBody: 'Pagala a tiempo para que tu empresa siga usando MICROS sin cortes.',
  dueTitle: 'Hoy vence tu membresía',
  dueBody: (amountUsd: string, suspendsOn: string) =>
    `Este mes pagás US$ ${amountUsd}. Si el ${dayMonth(suspendsOn)} sigue sin pagar, la empresa se suspende.`,
  lastDayTitle: 'Mañana se suspende tu empresa',
  lastDayBody: (dueOn: string) =>
    `La membresía venció el ${dayMonth(dueOn)} y sigue sin pagar. Pagala hoy para que tu empresa siga funcionando.`,
  suspendedTitle: 'Tu empresa quedó suspendida',
  suspendedBody: (dueOn: string) =>
    `La membresía venció el ${dayMonth(dueOn)} y no se pagó. Cuando se registre el pago, la empresa vuelve a funcionar.`,
} as const;

/** Los días de gracia por defecto (doc 5, `membership_grace_days`). */
export const MEMBERSHIP_GRACE_DAYS = 5;
/** Cuántos días antes del vencimiento sale el recordatorio (D-57, como el de cuota). */
export const MEMBERSHIP_REMINDER_DAYS_BEFORE = 3;
/** Desde qué hora de la empresa salen los recordatorios (D-57, como el de cuota). */
export const MEMBERSHIP_REMINDER_TIME = '09:00';

/** Qué hizo una corrida del cierre del mes (P-06). */
export interface CloseMonthsResult {
  /** Períodos que terminaron sin pagar. */
  closed: number;
  /** Períodos nuevos. */
  opened: number;
  /** Empresas que se quedaron sin período nuevo porque no hay ninguna franja vigente. */
  withoutTier: number;
}

/** Qué hizo una corrida de vencimientos (P-15, P-16). */
export interface CheckDuesResult {
  reminders: number;
  suspended: number;
}

/** Una empresa que subió de franja al activar un pasajero (RN-10), para avisarle (P-17). */
export interface TierUpgrade {
  periodId: bigint;
  priceTierId: bigint;
  /** El mes ya estaba pagado: la franja nueva va desde el mes siguiente (D-57). */
  nextMonth: boolean;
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
  /**
   * El cierre del mes (P-06, RN-10, RN-14): el período que terminó sin pagar queda `UNPAID`, y a una empresa
   * activa se le abre el siguiente en su día de vencimiento, con la franja de sus pasajeros activos en ese
   * momento. Suspendida o de baja no se le abren meses; al volver, el siguiente arranca en su próximo
   * vencimiento (D-57).
   */
  closeMonths(): Promise<CloseMonthsResult>;
  /**
   * Los recordatorios de la membresía (P-15) y la suspensión por falta de pago a los días de gracia (P-16,
   * RN-13). Cada recordatorio sale una vez por vencimiento, desde las 09:00 de la empresa.
   */
  checkDues(): Promise<CheckDuesResult>;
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
  parameters: ParameterService;
  realtime: Pick<Realtime, 'disconnectUser'>;
  notices: { sentWith(scope: CompanyScope, type: 'MEMBERSHIP', data: Record<string, string>): Promise<boolean> };
  clock: Clock;
  logger: Logger;
}): MembershipService {
  const { membership, companies, messages: people, transactions, changeLog, notifications, clock, logger } = deps;
  const { parameters, realtime, notices } = deps;

  /** Un recordatorio a los administradores, una sola vez por vencimiento y tipo (P-15, P-16). */
  async function remind(scope: CompanyScope, reminder: string, dueOn: string, title: string, body: string) {
    const data = { reminder, dueOn };
    if (await notices.sentWith(scope, 'MEMBERSHIP', data)) return false;
    await notifications.notify(scope, { type: 'MEMBERSHIP', userIds: await people.admins(scope), title, body, data });
    return true;
  }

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

    async closeMonths() {
      const now = clock();
      const result: CloseMonthsResult = { closed: 0, opened: 0, withoutTier: 0 };
      for (const company of await membership.billedCompanies()) {
        const scope = { companyId: company.id };
        const today = dateInZone(now, company.timeZone);
        await transactions.run(async (tx) => {
          // Con la empresa bloqueada: dos servidores a la vez no abren dos meses.
          const { status } = (await companies.lockStatus(company.id, tx))!;
          result.closed += await membership.closeEnded(scope, today, tx);
          if (status !== 'ACTIVE') return;
          const { latest } = (await membership.billing(scope, tx))!;
          const following = addDays(latest.endsOn, 1);
          // Si estuvo suspendida o de baja, el mes siguiente arranca en el vencimiento que sigue a su vuelta (D-57).
          const since = await membership.activeSince(scope, tx);
          const back = since && dateInZone(since, company.timeZone);
          const startsOn = firstDueDateFrom(back && back > following ? back : following, company.billingDay);
          if (startsOn > today) return;
          // Los dados de baja ya no cuentan: el mes nuevo arranca con los activos de hoy (RN-10, RN-14).
          const passengers = await membership.countActivePassengers(scope, tx);
          const tier =
            (await membership.findPriceTier(passengers, startsOn, tx)) ??
            (await membership.findLowestPriceTier(startsOn, tx));
          if (!tier) {
            result.withoutTier++;
            logger.error({ companyId: company.id.toString(), passengers, startsOn }, 'no price tier for the month');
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
          result.opened++;
        });
      }
      logger.info(result, 'membership months closed');
      return result;
    },

    async checkDues() {
      const now = clock();
      const graceDays = await parameters.getNonNegativeInteger('membership_grace_days', MEMBERSHIP_GRACE_DAYS);
      const result: CheckDuesResult = { reminders: 0, suspended: 0 };
      for (const company of await membership.billedCompanies()) {
        const scope = { companyId: company.id };
        const today = dateInZone(now, company.timeZone);
        const owedSince = (await membership.billing(scope))!.oldestUnpaidDueOn;
        // Pasados los días de gracia desde el vencimiento sin pagar más viejo, se suspende sola (P-16, RN-13).
        const suspends = owedSince !== null && addDays(owedSince, graceDays) <= today;
        const suspended =
          suspends &&
          (await transactions.run(async (tx) => {
            const { status } = (await companies.lockStatus(company.id, tx))!;
            if (status !== 'ACTIVE' || !(await membership.owes(company.id, today, tx))) return false;
            await companies.setStatus(
              company.id,
              { status: 'SUSPENDED', suspendedAt: now, suspensionReason: 'NONPAYMENT' },
              tx,
            );
            // Lo hizo el sistema solo: sin usuario, la API lo muestra como «Sistema».
            await changeLog.record(
              {
                companyId: company.id,
                userId: null,
                entity: 'company',
                entityId: company.id,
                action: 'UPDATE',
                before: { status: 'ACTIVE', suspensionReason: null },
                after: { status: 'SUSPENDED', suspensionReason: 'NONPAYMENT' },
              },
              tx,
            );
            return true;
          }));
        if (suspended) {
          result.suspended++;
          // Nadie entra más: se corta el tiempo real, como al suspenderla a mano (P-02).
          for (const userId of await companies.userIds(company.id)) realtime.disconnectUser(userId);
          const { suspendedTitle, suspendedBody } = membershipMessages;
          await remind(scope, 'SUSPENDED', owedSince, suspendedTitle, suspendedBody(owedSince));
          continue;
        }
        const { status } = (await companies.findCurrent(scope))!;
        if (status !== 'ACTIVE' || timeInZone(now, company.timeZone) < MEMBERSHIP_REMINDER_TIME) continue;
        const { latest } = (await membership.billing(scope))!;
        const next = addDays(latest.endsOn, 1);
        const due = [
          today === addDays(next, -MEMBERSHIP_REMINDER_DAYS_BEFORE) && {
            reminder: 'BEFORE',
            dueOn: next,
            title: membershipMessages.beforeTitle(next),
            body: membershipMessages.beforeBody,
          },
          latest.dueOn === today &&
            latest.status !== 'PAID' && {
              reminder: 'DUE',
              dueOn: today,
              title: membershipMessages.dueTitle,
              body: membershipMessages.dueBody(latest.amountUsd, addDays(today, graceDays)),
            },
          // El último día de gracia (con uno solo, es el mismo del vencimiento: alcanza con ese).
          owedSince !== null &&
            graceDays > 1 &&
            addDays(owedSince, graceDays - 1) === today && {
              reminder: 'LAST_DAY',
              dueOn: owedSince,
              title: membershipMessages.lastDayTitle,
              body: membershipMessages.lastDayBody(owedSince),
            },
        ];
        for (const one of due) {
          if (one && (await remind(scope, one.reminder, one.dueOn, one.title, one.body))) result.reminders++;
        }
      }
      logger.info(result, 'membership dues checked');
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
          // Solo una suspendida tiene motivo: la que volvió a activa o está de baja lo tiene en null.
          company.suspensionReason === 'NONPAYMENT' && !(await membership.owes(companyId, today, tx));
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
      // Sin mes en curso: en la prueba, el primero; de vuelta de una suspensión, el próximo vencimiento (D-57).
      const restart = months.length > 0 ? today : company.trialEndsOn;
      const following = current
        ? addDays(current.endsOn, 1)
        : restart && firstDueDateFrom(restart, company.billingDay);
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
      // En la prueba no hay período.
      if (!period) return null;
      const passengers = await membership.countActivePassengers(scope, tx);
      // Dentro del período la franja no baja (RN-10).
      if (passengers <= period.peakPassengers) return null;
      const covered = period.maxPassengers === null || passengers <= period.maxPassengers;
      const tier = covered ? null : await membership.findPriceTier(passengers, today, tx);
      if (period.status === 'PAID') {
        // Un mes pagado queda como se pagó: la franja nueva va desde el mes siguiente, que arranca con los
        // activos de ese día (D-57). Solo se avisa.
        return (
          tier && { periodId: period.id, priceTierId: tier.id, nextMonth: true, passengers, amountUsd: tier.priceUsd }
        );
      }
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
      return { periodId: period.id, priceTierId: tier.id, nextMonth: false, passengers, amountUsd: tier.priceUsd };
    },

    async announceUpgrade(scope, upgrade) {
      if (!upgrade) return;
      // Un aviso por mes y franja: en un mes pagado, cada pasajero que se suma la volvería a pasar (D-57).
      const data = { membershipPeriodId: upgrade.periodId.toString(), priceTierId: upgrade.priceTierId.toString() };
      if (await notices.sentWith(scope, 'MEMBERSHIP', data)) return;
      const body = upgrade.nextMonth ? membershipMessages.upgradeNextMonthBody : membershipMessages.upgradeBody;
      await notifications.notify(scope, {
        type: 'MEMBERSHIP',
        userIds: await people.admins(scope),
        title: membershipMessages.upgradeTitle,
        body: body(upgrade.passengers, upgrade.amountUsd),
        data,
      });
    },
  };
}
