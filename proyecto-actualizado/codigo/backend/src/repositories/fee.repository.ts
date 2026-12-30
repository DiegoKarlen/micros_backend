import type { PrismaClient } from '../generated/prisma/client';
import { fromDbDate, fromDbTime, toDbDate, toDbTime } from '../lib/dates';
import { assertCompanyScope, companyWhere, type CompanyScope } from './company-scope';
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

/** Un mes pagado de una familia (fee_payment, C-04, C-10). */
export interface FeePaymentRecord {
  id: bigint;
  familyId: bigint;
  /** AAAA-MM */
  month: string;
  /** AAAA-MM-DD */
  paidOn: string;
  note: string | null;
  recordedBy: { id: bigint; firstName: string; lastName: string };
  createdAt: Date;
  undoneAt: Date | null;
}

/** Una familia con lo que hace falta para su cuota: sus chicos y sus pagos, del más nuevo al más viejo. */
export interface FamilyFeeRecord {
  id: bigint;
  name: string;
  /** El día propio; null usa el de la empresa (C-02). */
  feeDueDay: number | null;
  passengers: {
    id: bigint;
    firstName: string;
    lastName: string;
    activatedAt: Date | null;
    deactivatedAt: Date | null;
  }[];
  payments: FeePaymentRecord[];
}

export interface NewFeePayment {
  familyId: bigint;
  month: string;
  paidOn: string;
  note: string | null;
  recordedBy: bigint;
  createdAt: Date;
}

export interface StoredFeeSettings {
  enabled: boolean;
  /** AAAA-MM-DD: el día en que se prendió el módulo por primera vez; null si nunca (D-51). */
  enabledOn: string | null;
  settings: FeeSettingsRecord | null;
}

/** FeeRepository (doc 8, módulo 16): mensualidades de las familias de la empresa activa. */
export interface FeeRepository {
  /** Si el módulo está prendido (company.fees_enabled, C-01) y su configuración, si ya tiene. */
  settings(scope: CompanyScope, tx?: Tx): Promise<StoredFeeSettings>;
  /** Prende o apaga el módulo y guarda su configuración y el día en que se prendió por primera vez (C-01). */
  saveSettings(
    scope: CompanyScope,
    saved: { enabled: boolean; enabledOn: string | null; settings: FeeSettingsRecord },
    tx?: Tx,
  ): Promise<void>;
  /** La familia de la empresa activa con sus chicos y sus pagos; null si no es de ella (RN-08). */
  familyFee(scope: CompanyScope, familyId: bigint, tx?: Tx): Promise<FamilyFeeRecord | null>;
  /**
   * Las familias con algún chico activo (C-05), por nombre, con sus pagos sin deshacer. Con `routeId` o
   * `driverId`, solo las que tienen un chico en ese recorrido o en uno de ese conductor.
   */
  familyFees(scope: CompanyScope, filter: { routeId?: bigint; driverId?: bigint }): Promise<FamilyFeeRecord[]>;
  /**
   * Las empresas en prueba o activas con el módulo prendido, de toda la base, con su zona horaria. Lo usa
   * solo `feeRemindersJob` (C-06).
   */
  enabledCompanies(): Promise<{ companyId: bigint; timeZone: string }[]>;
  /** Bloquea la familia hasta que termine la transacción, para que dos pagos a la vez no marquen el mismo mes. */
  lockFamily(scope: CompanyScope, familyId: bigint, tx: Tx): Promise<void>;
  /** El día de vencimiento propio de la familia; null vuelve al de la empresa (C-02). */
  setDueDay(scope: CompanyScope, familyId: bigint, dueDay: number | null, tx?: Tx): Promise<void>;
  createPayment(scope: CompanyScope, payment: NewFeePayment, tx?: Tx): Promise<FeePaymentRecord>;
  /** Un pago de una familia de la empresa activa, deshecho o no; null si no es de ella. */
  findPayment(scope: CompanyScope, id: bigint, tx?: Tx): Promise<FeePaymentRecord | null>;
  /** Lo deshace (C-04). Uno ya deshecho no cambia: devuelve false. */
  undoPayment(scope: CompanyScope, id: bigint, now: Date, tx?: Tx): Promise<boolean>;
}

const paymentSelect = {
  id: true,
  familyId: true,
  month: true,
  paidOn: true,
  note: true,
  createdAt: true,
  undoneAt: true,
  recordedByUser: { select: { id: true, firstName: true, lastName: true } },
} as const;

type PaymentRow = {
  id: bigint;
  familyId: bigint;
  month: string;
  paidOn: Date;
  note: string | null;
  createdAt: Date;
  undoneAt: Date | null;
  recordedByUser: { id: bigint; firstName: string; lastName: string };
};

const toPayment = ({ recordedByUser, paidOn, ...row }: PaymentRow): FeePaymentRecord => ({
  ...row,
  paidOn: fromDbDate(paidOn),
  recordedBy: recordedByUser,
});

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
        enabledOn: row?.enabledOn ? fromDbDate(row.enabledOn) : null,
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

    async saveSettings(scope, { enabled, enabledOn, settings }, tx) {
      assertCompanyScope(scope);
      const db = dbOf(prisma, tx);
      const data = {
        ...settings,
        reminderTime: toDbTime(settings.reminderTime),
        enabledOn: enabledOn === null ? null : toDbDate(enabledOn),
      };
      await db.company.update({ where: { id: scope.companyId }, data: { feesEnabled: enabled } });
      await db.feeSettings.upsert({
        where: { companyId: scope.companyId },
        create: { companyId: scope.companyId, ...data },
        update: data,
      });
    },

    async familyFee(scope, familyId, tx) {
      const row = await dbOf(prisma, tx).family.findFirst({
        where: companyWhere(scope, { id: familyId }),
        select: {
          id: true,
          name: true,
          feeDueDay: true,
          passengers: {
            select: { id: true, firstName: true, lastName: true, activatedAt: true, deactivatedAt: true },
            orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
          },
          feePayments: { select: paymentSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
        },
      });
      if (!row) return null;
      const { feePayments, ...family } = row;
      return { ...family, payments: feePayments.map(toPayment) };
    },

    async enabledCompanies() {
      const rows = await prisma.company.findMany({
        where: { feesEnabled: true, status: { in: ['TRIAL', 'ACTIVE'] } },
        select: { id: true, timeZone: true },
        orderBy: { id: 'asc' },
      });
      return rows.map((row) => ({ companyId: row.id, timeZone: row.timeZone }));
    },

    async familyFees(scope, { routeId, driverId }) {
      const route = routeId === undefined && driverId === undefined ? undefined : { id: routeId, driverId };
      const rows = await prisma.family.findMany({
        where: companyWhere(scope, {
          passengers: {
            some: {
              activatedAt: { not: null },
              deactivatedAt: null,
              ...(route && { routeAssignments: { some: { deactivatedAt: null, route } } }),
            },
          },
        }),
        select: {
          id: true,
          name: true,
          feeDueDay: true,
          passengers: {
            select: { id: true, firstName: true, lastName: true, activatedAt: true, deactivatedAt: true },
            orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
          },
          feePayments: {
            where: { undoneAt: null },
            select: paymentSelect,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ feePayments, ...family }) => ({ ...family, payments: feePayments.map(toPayment) }));
    },

    async lockFamily(scope, familyId, tx) {
      assertCompanyScope(scope);
      await dbOf(prisma, tx)
        .$queryRaw`SELECT id FROM family WHERE id = ${familyId} AND company_id = ${scope.companyId} FOR UPDATE`;
    },

    async setDueDay(scope, familyId, dueDay, tx) {
      await dbOf(prisma, tx).family.updateMany({
        where: companyWhere(scope, { id: familyId }),
        data: { feeDueDay: dueDay },
      });
    },

    async createPayment(scope, { familyId, month, paidOn, note, recordedBy, createdAt }, tx) {
      const db = dbOf(prisma, tx);
      // La familia tiene que ser de la empresa activa (RN-08): si no, no se crea nada.
      await db.family.findFirstOrThrow({ where: companyWhere(scope, { id: familyId }), select: { id: true } });
      const row = await db.feePayment.create({
        data: { familyId, month, paidOn: toDbDate(paidOn), note, recordedBy, createdAt },
        select: paymentSelect,
      });
      return toPayment(row);
    },

    async findPayment(scope, id, tx) {
      const row = await dbOf(prisma, tx).feePayment.findFirst({
        where: { id, family: companyWhere(scope) },
        select: paymentSelect,
      });
      return row ? toPayment(row) : null;
    },

    async undoPayment(scope, id, now, tx) {
      const { count } = await dbOf(prisma, tx).feePayment.updateMany({
        where: { id, undoneAt: null, family: companyWhere(scope) },
        data: { undoneAt: now },
      });
      return count === 1;
    },
  };
}
