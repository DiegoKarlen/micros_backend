import type { FeeSettings, UpdateFeeSettingsRequest } from '@micros/shared';
import type { FeeRepository, FeeSettingsRecord } from '../repositories/fee.repository';
import type { Transactions } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { companyScopeOf, type Access } from './permission.service';

/**
 * Lo que tiene una empresa que nunca configuró el módulo (C-01, C-02, C-06, C-07, C-12): vence el 10,
 * avisa 3 días antes y el día del vencimiento, repite cada 3 días a las 9 y el conductor no ve nada.
 */
export const DEFAULT_FEE_SETTINGS: FeeSettingsRecord = {
  dueDay: 10,
  reminderDaysBefore: 3,
  remindOnDueDay: true,
  repeatEveryDays: 3,
  reminderTime: '09:00',
  reminderText:
    'Hola, te recordamos que se acerca el vencimiento de la cuota del micro. Si ya la pagaste, no tengas en cuenta este mensaje.',
  driverPermission: 'NONE',
};

/** FeeService (doc 8, módulo 16): las mensualidades que las familias le pagan a la empresa (C-01 a C-12). */
export interface FeeService {
  /** La configuración del módulo; sin guardar, la de base (C-01). */
  settings(access: Access): Promise<FeeSettings>;
  /** Prende o apaga el módulo y guarda su configuración. Apagarlo no borra nada (C-01). */
  updateSettings(access: Access, input: UpdateFeeSettingsRequest): Promise<FeeSettings>;
}

export function createFeeService(deps: {
  fees: FeeRepository;
  transactions: Transactions;
  changeLog: ChangeLogService;
}): FeeService {
  const { fees, transactions, changeLog } = deps;

  const toDto = ({ enabled, settings }: { enabled: boolean; settings: FeeSettingsRecord | null }): FeeSettings => ({
    enabled,
    ...(settings ?? DEFAULT_FEE_SETTINGS),
  });

  return {
    async settings(access) {
      return toDto(await fees.settings(companyScopeOf(access)));
    },

    async updateSettings(access, { enabled, ...settings }) {
      const scope = companyScopeOf(access);
      return transactions.run(async (tx) => {
        const before = toDto(await fees.settings(scope, tx));
        const after = { enabled, ...settings };
        if (JSON.stringify(before) === JSON.stringify(after)) return before;
        await fees.saveSettings(scope, enabled, settings, tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'fee_settings',
            entityId: scope.companyId,
            action: 'UPDATE',
            before,
            after,
          },
          tx,
        );
        return after;
      });
    },
  };
}
