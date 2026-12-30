import type {
  FamilyFee,
  FamilyFeeItem,
  FeeFamiliesQuery,
  FeeFamiliesResponse,
  FeeStatus,
  FeeSettings,
  RecordFeePaymentRequest,
  UpdateFamilyFeeRequest,
  UpdateFeeSettingsRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { spreadsheet, XLSX_TYPE, type SheetColumn } from '../lib/spreadsheet';
import { dateInZone, timeInZone, zonedDateTime } from '../lib/dates';
import { AppError, notFound } from '../lib/errors';
import {
  dueDateOf,
  feeNoticeTexts,
  feeStateOf,
  firstFeeMonth,
  nextMonth,
  remindsToday,
  type FeeState,
} from '../lib/fees';
import type { CompanyRepository } from '../repositories/company.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type {
  FamilyFeeRecord,
  FeePaymentRecord,
  FeeRepository,
  FeeSettingsRecord,
  StoredFeeSettings,
} from '../repositories/fee.repository';
import type { NotificationRepository } from '../repositories/notification.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { isAdmin, type FamilyAccess } from './family-access';
import type { ExportFile } from './export.service';
import type { NotificationService } from './notification.service';
import { companyScopeOf, permissionMessages, type Access } from './permission.service';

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

export const feeMessages = {
  notStarted: 'Esta familia todavía no tiene chicos activos: no hay cuotas para registrar.',
  othersPayment: 'Solo podés deshacer los pagos que registraste vos.',
} as const;

/** FeeService (doc 8, módulo 16): las mensualidades que las familias le pagan a la empresa (C-01 a C-12). */
export interface FeeService {
  /** La configuración del módulo; sin guardar, la de base (C-01). */
  settings(access: Access): Promise<FeeSettings>;
  /** Prende o apaga el módulo y guarda su configuración. Apagarlo no borra nada (C-01). */
  updateSettings(access: Access, input: UpdateFeeSettingsRequest): Promise<FeeSettings>;
  /** El estado, el vencimiento y los pagos de una familia (C-03, C-09, C-10). */
  family(access: Access, familyId: bigint): Promise<FamilyFee>;
  /** El día de vencimiento propio de la familia, o el de la empresa con null (C-02). */
  updateFamily(access: Access, familyId: bigint, input: UpdateFamilyFeeRequest): Promise<FamilyFee>;
  /** Marca como pagado el mes más viejo sin pagar, con la fecha de hoy (C-04, D-51). */
  recordPayment(access: Access, familyId: bigint, input: RecordFeePaymentRequest): Promise<FamilyFee>;
  /** Deshace un pago (C-04). Repetirlo no cambia nada. */
  undoPayment(access: Access, paymentId: bigint): Promise<FamilyFee>;
  /** Las familias con su estado y el resumen del mes (C-05, C-11). El conductor, las de sus recorridos (C-12). */
  families(access: Access, query: FeeFamiliesQuery): Promise<FeeFamiliesResponse>;
  /** El listado con los mismos filtros, en Excel (C-05). */
  exportFamilies(access: Access, query: FeeFamiliesQuery): Promise<ExportFile>;
  /** Los recordatorios de hoy de todas las empresas con el módulo prendido (C-06): los corre `feeRemindersJob`. */
  sendReminders(): Promise<{ sent: number }>;
}

const paymentLog = ({ familyId, month, paidOn, note }: FeePaymentRecord) => ({
  familyId: familyId.toString(),
  month,
  paidOn,
  note,
});

/** El módulo prendido: su configuración y desde cuándo (D-51). */
interface EnabledFees {
  enabledOn: string;
  settings: FeeSettingsRecord;
}

const STATUSES: Record<FeeStatus, string> = { UP_TO_DATE: 'Al día', DUE_SOON: 'Por vencer', OVERDUE: 'Vencida' };

/** Las columnas del Excel de cuotas (C-05). */
export const feeColumns: SheetColumn<FamilyFeeItem>[] = [
  { header: 'Familia', width: 24, value: (fee) => fee.family.name },
  {
    header: 'Chicos',
    width: 36,
    value: (fee) => fee.passengers.map((one) => `${one.firstName} ${one.lastName}`).join(', '),
  },
  { header: 'Estado', width: 12, value: (fee) => STATUSES[fee.status!] },
  { header: 'Debe desde', width: 12, value: (fee) => fee.owedSince ?? '' },
  { header: 'Próximo vencimiento', width: 20, value: (fee) => fee.next!.dueDate },
  { header: 'Día de vencimiento', width: 19, value: (fee) => fee.dueDay },
];

export function createFeeService(deps: {
  fees: FeeRepository;
  companies: CompanyRepository;
  routes: RouteRepository;
  familyAccess: FamilyAccess;
  familyMembers: FamilyMemberRepository;
  notifications: NotificationRepository;
  notifier: NotificationService;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): FeeService {
  const { fees, companies, routes, familyAccess, familyMembers, notifications, notifier } = deps;
  const { transactions, changeLog, clock } = deps;

  const settingsDto = ({ enabled, settings }: StoredFeeSettings): FeeSettings => ({
    enabled,
    ...(settings ?? DEFAULT_FEE_SETTINGS),
  });

  async function today(scope: CompanyScope): Promise<{ date: string; timeZone: string }> {
    // authorize ya comprobó que la empresa activa existe.
    const { timeZone } = (await companies.findCurrent(scope))!;
    return { date: dateInZone(clock(), timeZone), timeZone };
  }

  /**
   * Apagado, el módulo no existe para nadie (C-01, RN-60). Prendido siempre tiene su fila y el día en que
   * se prendió: los guarda `updateSettings` (o la migración, para las que ya lo tenían).
   */
  async function enabledSettings(scope: CompanyScope, tx?: Tx): Promise<EnabledFees> {
    const stored = await fees.settings(scope, tx);
    if (!stored.enabled) throw notFound();
    return { enabledOn: stored.enabledOn!, settings: stored.settings! };
  }

  /** Si el conductor maneja un recorrido de algún chico de la familia (C-12, como RN-25). */
  async function drives(scope: CompanyScope, userId: bigint, family: FamilyFeeRecord) {
    const routeIds = await routes.idsOfPassengers(
      scope,
      family.passengers.map((one) => one.id),
    );
    for (const routeId of routeIds) {
      if ((await routes.findById(scope, routeId))!.driver?.id === userId) return true;
    }
    return false;
  }

  /**
   * Quién llega a la cuota de una familia: el administrador a todas; el conductor, según el permiso que
   * le dio la empresa (C-12), a las de los chicos de sus recorridos; el responsable, a la suya, solo para
   * verla (C-09). El autorizado, nunca (RN-63). Devuelve los chicos que puede ver quien pide.
   */
  async function reach(
    access: Access,
    { settings }: EnabledFees,
    family: FamilyFeeRecord | null,
    record: boolean,
  ): Promise<FamilyFeeRecord> {
    if (!family) throw notFound();
    if (isAdmin(access)) return family;
    const scope = companyScopeOf(access);
    const permission = settings.driverPermission;
    const allowed = permission === 'VIEW_AND_RECORD' || (permission === 'VIEW' && !record);
    const driver = access.roles.has('DRIVER');
    if (driver && allowed && (await drives(scope, access.userId, family))) return family;
    if (!record && access.roles.has('GUARDIAN')) {
      const { passengers } = await familyAccess.family(access, family.id);
      const mine = new Set(passengers.map((one) => one.id));
      return { ...family, passengers: family.passengers.filter((one) => mine.has(one.id)) };
    }
    if (driver && !allowed) throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
    throw notFound();
  }

  /**
   * Desde qué mes debe la familia (D-51): el del primer chico activo o, si es más tarde, el primer
   * vencimiento desde que se prendió el módulo. Solo para una familia que tuvo alguno.
   */
  function firstMonthOf(family: FamilyFeeRecord, { enabledOn }: EnabledFees, dueDay: number, timeZone: string) {
    const [first] = family.passengers
      .filter((one) => one.activatedAt !== null)
      .map((one) => dateInZone(one.activatedAt!, timeZone))
      .sort();
    const enabledMonth = enabledOn.slice(0, 7);
    const sinceEnabled = enabledOn <= dueDateOf(enabledMonth, dueDay) ? enabledMonth : nextMonth(enabledMonth);
    return [firstFeeMonth(first!), sinceEnabled].sort()[1]!;
  }

  const activeOf = (family: FamilyFeeRecord) =>
    family.passengers.filter((one) => one.activatedAt !== null && one.deactivatedAt === null);

  /** El estado de la cuota hoy; sin chicos activos no debe nada (RN-62). */
  function stateOf(family: FamilyFeeRecord, enabled: EnabledFees, day: { date: string; timeZone: string }) {
    const { settings } = enabled;
    const dueDay = family.feeDueDay ?? settings.dueDay;
    const paidMonths = new Set(family.payments.filter((one) => one.undoneAt === null).map((one) => one.month));
    if (activeOf(family).length === 0) return null;
    return feeStateOf({
      firstMonth: firstMonthOf(family, enabled, dueDay, day.timeZone),
      paidMonths,
      dueDay,
      daysBefore: settings.reminderDaysBefore,
      today: day.date,
    });
  }

  /** Los responsables de los chicos activos de la familia: los autorizados no reciben nada de cuotas (RN-63). */
  async function guardiansOf(scope: CompanyScope, family: FamilyFeeRecord): Promise<bigint[]> {
    const links = await familyMembers.listActive(
      scope,
      activeOf(family).map((one) => one.id),
    );
    return [...new Set(links.filter((one) => one.type === 'GUARDIAN').map((one) => one.userId))];
  }

  async function remind(scope: CompanyScope, family: FamilyFeeRecord, state: FeeState, text: string, since: Date) {
    const guardians = await guardiansOf(scope, family);
    // Uno por día: el de hoy ya salió si tiene un aviso de cuota desde la medianoche (D-54).
    const already = new Set(await notifications.sentSince(scope, 'FEE', guardians, since));
    const userIds = guardians.filter((one) => !already.has(one));
    if (userIds.length === 0) return false;
    await notifier.notify(scope, {
      type: 'FEE',
      userIds,
      title: feeNoticeTexts.reminder(state),
      body: text,
      data: { familyId: family.id.toString() },
    });
    return true;
  }

  function itemOf(
    family: FamilyFeeRecord,
    enabled: EnabledFees,
    day: { date: string; timeZone: string },
  ): FamilyFeeItem {
    const dueDay = family.feeDueDay ?? enabled.settings.dueDay;
    const active = activeOf(family);
    const state = stateOf(family, enabled, day);
    return {
      family: { id: family.id.toString(), name: family.name },
      passengers: active.map(({ id, firstName, lastName }) => ({ id: id.toString(), firstName, lastName })),
      dueDay,
      customDueDay: family.feeDueDay,
      status: state?.status ?? null,
      owedSince: state?.owedSince ?? null,
      next: state?.next ?? null,
    };
  }

  function familyDto(
    family: FamilyFeeRecord,
    enabled: EnabledFees,
    day: { date: string; timeZone: string },
  ): FamilyFee {
    return {
      ...itemOf(family, enabled, day),
      payments: family.payments.map((one) => ({
        id: one.id.toString(),
        month: one.month,
        paidOn: one.paidOn,
        note: one.note,
        recordedBy: {
          id: one.recordedBy.id.toString(),
          firstName: one.recordedBy.firstName,
          lastName: one.recordedBy.lastName,
        },
        createdAt: one.createdAt.toISOString(),
        undoneAt: one.undoneAt?.toISOString() ?? null,
      })),
    };
  }

  /** La cuota después de un cambio. Solo cambian la empresa y el conductor, que ven a todos los chicos. */
  async function reload(scope: CompanyScope, familyId: bigint, enabled: EnabledFees, tx: Tx) {
    return familyDto((await fees.familyFee(scope, familyId, tx))!, enabled, await today(scope));
  }

  /** El listado de cuotas con su resumen (C-05, C-11). */
  async function listFamilies(access: Access, { status, routeId }: FeeFamiliesQuery): Promise<FeeFamiliesResponse> {
    const scope = companyScopeOf(access);
    const enabled = await enabledSettings(scope);
    const driverId = isAdmin(access) ? undefined : access.userId;
    // El conductor sin permiso no ve nada de cuotas (C-12).
    if (driverId !== undefined && enabled.settings.driverPermission === 'NONE') {
      throw new AppError(403, 'FORBIDDEN', permissionMessages.forbidden);
    }
    const day = await today(scope);
    const all = (
      await fees.familyFees(scope, { routeId: routeId === undefined ? undefined : BigInt(routeId), driverId })
    ).map((family) => itemOf(family, enabled, day));
    const count = (one: FeeStatus) => all.filter((fee) => fee.status === one).length;
    return {
      month: day.date.slice(0, 7),
      summary: { upToDate: count('UP_TO_DATE'), dueSoon: count('DUE_SOON'), overdue: count('OVERDUE') },
      families: status === undefined ? all : all.filter((fee) => fee.status === status),
    };
  }

  return {
    async sendReminders() {
      const now = clock();
      let sent = 0;
      for (const { companyId, timeZone } of await fees.enabledCompanies()) {
        const scope = { companyId };
        const enabled = await enabledSettings(scope);
        const { settings } = enabled;
        // A la hora elegida; si el servidor estaba apagado, apenas vuelve, hasta la medianoche (D-54).
        if (timeInZone(now, timeZone) < settings.reminderTime) continue;
        const day = { date: dateInZone(now, timeZone), timeZone };
        const since = zonedDateTime(day.date, '00:00', timeZone);
        for (const family of await fees.familyFees(scope, {})) {
          const state = stateOf(family, enabled, day);
          if (!state || !remindsToday(state, settings, day.date)) continue;
          if (await remind(scope, family, state, settings.reminderText, since)) sent += 1;
        }
      }
      return { sent };
    },

    async settings(access) {
      return settingsDto(await fees.settings(companyScopeOf(access)));
    },

    async updateSettings(access, { enabled, ...settings }) {
      const scope = companyScopeOf(access);
      const { date } = await today(scope);
      return transactions.run(async (tx) => {
        const stored = await fees.settings(scope, tx);
        const before = settingsDto(stored);
        const after = { enabled, ...settings };
        if (JSON.stringify(before) === JSON.stringify(after)) return before;
        // Se debe desde la primera vez que se prendió: apagarlo y prenderlo no cambia ese día (D-51).
        const enabledOn = stored.enabledOn ?? (enabled ? date : null);
        await fees.saveSettings(scope, { enabled, enabledOn, settings }, tx);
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

    families: listFamilies,

    async exportFamilies(access, query) {
      const { families } = await listFamilies(access, query);
      const { date } = await today(companyScopeOf(access));
      return {
        filename: `cuotas-${date}.xlsx`,
        contentType: XLSX_TYPE,
        content: await spreadsheet('Cuotas', feeColumns, families),
      };
    },

    async family(access, familyId) {
      const scope = companyScopeOf(access);
      const stored = await enabledSettings(scope);
      const family = await reach(access, stored, await fees.familyFee(scope, familyId), false);
      return familyDto(family, stored, await today(scope));
    },

    async updateFamily(access, familyId, { dueDay }) {
      const scope = companyScopeOf(access);
      return transactions.run(async (tx) => {
        const stored = await enabledSettings(scope, tx);
        await fees.lockFamily(scope, familyId, tx);
        // Solo el administrador (la matriz): llega a todas las familias de la empresa.
        const family = await fees.familyFee(scope, familyId, tx);
        if (!family) throw notFound();
        if (family.feeDueDay !== dueDay) {
          await fees.setDueDay(scope, familyId, dueDay, tx);
          await changeLog.record(
            {
              companyId: scope.companyId,
              userId: access.userId,
              entity: 'family',
              entityId: familyId,
              action: 'UPDATE',
              before: { feeDueDay: family.feeDueDay },
              after: { feeDueDay: dueDay },
            },
            tx,
          );
        }
        return reload(scope, family.id, stored, tx);
      });
    },

    async recordPayment(access, familyId, { note }) {
      const scope = companyScopeOf(access);
      const day = await today(scope);
      const done = await transactions.run(async (tx) => {
        const stored = await enabledSettings(scope, tx);
        // Dos pagos a la vez no marcan el mismo mes.
        await fees.lockFamily(scope, familyId, tx);
        const family = await reach(access, stored, await fees.familyFee(scope, familyId, tx), true);
        const { next, status } = familyDto(family, stored, day);
        if (!next) throw new AppError(409, 'FEE_NOT_STARTED', feeMessages.notStarted);
        const payment = await fees.createPayment(
          scope,
          {
            familyId,
            month: next.month,
            paidOn: day.date,
            note: note ?? null,
            recordedBy: access.userId,
            createdAt: clock(),
          },
          tx,
        );
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'fee_payment',
            entityId: payment.id,
            action: 'CREATE',
            after: paymentLog(payment),
          },
          tx,
        );
        return { fee: await reload(scope, family.id, stored, tx), family, wasOverdue: status === 'OVERDUE' };
      });
      // Una familia vencida que quedó sin deber nada: se cortan los recordatorios y se le avisa (C-08, D-54).
      if (done.wasOverdue && done.fee.owedSince === null) {
        await notifier.notify(scope, {
          type: 'FEE',
          userIds: await guardiansOf(scope, done.family),
          title: feeNoticeTexts.upToDate,
          body: feeNoticeTexts.upToDateBody,
          data: { familyId: familyId.toString() },
        });
      }
      return done.fee;
    },

    async undoPayment(access, paymentId) {
      const scope = companyScopeOf(access);
      return transactions.run(async (tx) => {
        const stored = await enabledSettings(scope, tx);
        const payment = await fees.findPayment(scope, paymentId, tx);
        if (!payment) throw notFound();
        await fees.lockFamily(scope, payment.familyId, tx);
        const family = await reach(access, stored, await fees.familyFee(scope, payment.familyId, tx), true);
        // El conductor deshace solo lo que registró él.
        if (!isAdmin(access) && payment.recordedBy.id !== access.userId) {
          throw new AppError(403, 'FORBIDDEN', feeMessages.othersPayment);
        }
        if (await fees.undoPayment(scope, paymentId, clock(), tx)) {
          await changeLog.record(
            {
              companyId: scope.companyId,
              userId: access.userId,
              entity: 'fee_payment',
              entityId: paymentId,
              action: 'DEACTIVATE',
              before: paymentLog(payment),
            },
            tx,
          );
        }
        return reload(scope, family.id, stored, tx);
      });
    },
  };
}
