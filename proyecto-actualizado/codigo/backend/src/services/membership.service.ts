import type { Clock } from '../lib/clock';
import { addDays, dateInZone, firstDueDateFrom, nextDueDate } from '../lib/dates';
import type { Logger } from '../lib/logger';
import type { MembershipRepository } from '../repositories/membership.repository';
import type { Transactions } from '../repositories/transaction';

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
}

export function createMembershipService(deps: {
  membership: MembershipRepository;
  transactions: Transactions;
  clock: Clock;
  logger: Logger;
}): MembershipService {
  const { membership, transactions, clock, logger } = deps;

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
          const startsOn = firstDueDateFrom(company.trialEndsOn, company.billingDay);
          const passengers = await membership.countActivePassengers(scope, tx);
          const tier = await membership.findPriceTier(passengers, startsOn, tx);
          if (!tier) {
            // La empresa igual sale de la prueba; el período se puede cargar cuando haya una franja.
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
  };
}
