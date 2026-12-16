import type { Clock } from '../lib/clock';
import type { ChangeLogEntry, ChangeLogRepository } from '../repositories/change-log.repository';
import type { Tx } from '../repositories/transaction';

/** ChangeLogService (doc 8, transversal): guarda cada alta, baja y cambio importante (E-09, RN-71). */
export interface ChangeLogService {
  /** Con `tx`, dentro de la misma transacción que el cambio: o quedan los dos o ninguno. */
  record(entry: ChangeLogEntry, tx?: Tx): Promise<void>;
}

export function createChangeLogService(deps: { changeLog: ChangeLogRepository; clock: Clock }): ChangeLogService {
  return {
    record: (entry, tx) => deps.changeLog.record(entry, deps.clock(), tx),
  };
}
