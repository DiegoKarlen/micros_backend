import type {
  AdminMembershipListQuery,
  MembershipMonth,
  MembershipMonthList,
  RecordMembershipPaymentRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, messages, notFound } from '../lib/errors';
import type { CompanyRepository } from '../repositories/company.repository';
import { addDays, dateInZone, firstDueDateFrom, nextDueDate } from '../lib/dates';
import type { Logger } from '../lib/logger';
import type { MembershipMonthRecord, MembershipRepository } from '../repositories/membership.repository';
import type { Transactions } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

export const membershipMessages = {
  alreadyPaid: 'Ese mes ya está pagado.',
  futurePayment: 'El pago no puede ser de un día que todavía no llegó.',
} as const;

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
}

export function createMembershipService(deps: {
  membership: MembershipRepository;
  companies: CompanyRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
  logger: Logger;
}): MembershipService {
  const { membership, companies, transactions, changeLog, clock, logger } = deps;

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
  };
}
