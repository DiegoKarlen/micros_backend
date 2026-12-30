import type { PrismaClient } from '../generated/prisma/client';
import { fromDbTime, toDbTime } from '../lib/dates';
import { assertCompanyScope, type CompanyScope } from './company-scope';
import { dbOf, type Tx } from './transaction';

/** La configuración guardada de las mensualidades (fee_settings, C-06, C-07, C-12). */
export interface FeeSettingsRecord {
  dueDay: number;
  reminderDaysBefore: number;
  remindOnDueDay: boolean;
  repeatEveryDays: number;
  /** HH:MM, en la zona de la empresa. */
  reminderTime: string;
  reminderText: string;
  driverPermission: 'NONE' | 'VIEW' | 'VIEW_AND_RECORD';
}

/** FeeRepository (doc 8, módulo 16): mensualidades de las familias de la empresa activa. */
export interface FeeRepository {
  /** Si el módulo está prendido (company.fees_enabled, C-01) y su configuración, si ya tiene. */
  settings(scope: CompanyScope, tx?: Tx): Promise<{ enabled: boolean; settings: FeeSettingsRecord | null }>;
  /** Prende o apaga el módulo y guarda su configuración (C-01). */
  saveSettings(scope: CompanyScope, enabled: boolean, settings: FeeSettingsRecord, tx?: Tx): Promise<void>;
}

export function createFeeRepository(prisma: PrismaClient): FeeRepository {
  return {
    async settings(scope, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const company = await db.company.findUniqueOrThrow({
        where: { id: scope.companyId },
        select: { feesEnabled: true },
      });
      const row = await db.feeSettings.findUnique({ where: { companyId: scope.companyId } });
      return {
        enabled: company.feesEnabled,
        settings: row && {
          dueDay: row.dueDay,
          reminderDaysBefore: row.reminderDaysBefore,
          remindOnDueDay: row.remindOnDueDay,
          repeatEveryDays: row.repeatEveryDays,
          reminderTime: fromDbTime(row.reminderTime),
          reminderText: row.reminderText,
          driverPermission: row.driverPermission,
        },
      };
    },

    async saveSettings(scope, enabled, settings, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const data = { ...settings, reminderTime: toDbTime(settings.reminderTime) };
      await db.company.update({ where: { id: scope.companyId }, data: { feesEnabled: enabled } });
      await db.feeSettings.upsert({
        where: { companyId: scope.companyId },
        create: { companyId: scope.companyId, ...data },
        update: data,
      });
    },
  };
}
