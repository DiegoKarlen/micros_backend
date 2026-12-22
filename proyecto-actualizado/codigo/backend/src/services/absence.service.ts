import type { Absence, AbsenceList, CreateAbsenceRequest, UpdateAbsenceRequest } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays } from '../lib/dates';
import { AppError, messages, notFound } from '../lib/errors';
import type { AbsenceRecord, AbsenceRepository } from '../repositories/absence.repository';
import type { PassengerRepository } from '../repositories/passenger.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Transactions } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { isAdmin, passengerInactive, type FamilyAccess } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteEditor } from './route-editor';

export const absenceServiceMessages = {
  pastStart: 'Elegí una fecha desde hoy en adelante.',
  longer: 'Para acortarla, elegí una fecha hasta anterior a la que tiene.',
  tooShort: 'La fecha hasta no puede ser anterior a hoy ni a la fecha desde.',
} as const;

/** AbsenceService (doc 8, módulo 9): «No viaja» hoy, mañana o un rango (F-11, R-11, RN-46). */
export interface AbsenceService {
  /** Las que siguen desde hoy. La familia, la empresa y el conductor del chico. */
  list(access: Access, passengerId: bigint): Promise<AbsenceList>;
  create(access: Access, passengerId: bigint, input: CreateAbsenceRequest): Promise<Absence>;
  /** Acorta un rango (F-11). */
  shorten(access: Access, passengerId: bigint, id: bigint, input: UpdateAbsenceRequest): Promise<Absence>;
  /** «Sí viaja»: la cancela. Si ya empezó, quedan los días que pasaron (H-03) y se corta en ayer. */
  cancel(access: Access, passengerId: bigint, id: bigint): Promise<void>;
}

const toDto = (absence: AbsenceRecord): Absence => ({
  ...absence,
  id: absence.id.toString(),
  passengerId: absence.passengerId.toString(),
  createdAt: absence.createdAt.toISOString(),
});

const logged = ({ startDate, endDate, direction, source }: AbsenceRecord) => ({
  startDate,
  endDate,
  direction,
  source,
});

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', messages.validation, { [field]: message });

export function createAbsenceService(deps: {
  absences: AbsenceRepository;
  passengers: PassengerRepository;
  routes: RouteRepository;
  familyAccess: FamilyAccess;
  routeEditor: RouteEditor;
  transactions: Transactions;
  changeLog: ChangeLogService;
  clock: Clock;
}): AbsenceService {
  const { absences, passengers, routes, familyAccess, routeEditor, transactions, changeLog, clock } = deps;

  /** La familia y la empresa como siempre; el conductor, solo los chicos de sus recorridos. */
  async function canRead(access: Access, passengerId: bigint) {
    if (isAdmin(access) || !access.roles.has('DRIVER')) return void (await familyAccess.passenger(access, passengerId));
    const scope = companyScopeOf(access);
    if (!(await passengers.findById(scope, passengerId))) throw notFound();
    for (const routeId of await routes.idsOfPassengers(scope, [passengerId])) {
      if ((await routes.findById(scope, routeId))?.driver?.id === access.userId) return;
    }
    // Además de conductor puede ser de la familia.
    await familyAccess.passenger(access, passengerId);
  }

  /** La de ese pasajero, que sigue desde hoy; si no, 404. */
  async function current(access: Access, passengerId: bigint, id: bigint) {
    const scope = companyScopeOf(access);
    const passenger = await familyAccess.guarded(access, passengerId);
    const today = await routeEditor.todayIn(scope);
    const absence = await absences.find(scope, passengerId, id);
    if (!absence || absence.endDate < today) throw notFound();
    return { scope, passenger, today, absence };
  }

  const record = (access: Access, before: AbsenceRecord | null, after: AbsenceRecord | null) => ({
    companyId: companyScopeOf(access).companyId,
    userId: access.userId,
    entity: 'absence',
    entityId: (after ?? before)!.id,
    passengerId: (after ?? before)!.passengerId,
    action: before === null ? ('CREATE' as const) : after === null ? ('DEACTIVATE' as const) : ('UPDATE' as const),
    before: before && logged(before),
    after: after && logged(after),
  });

  return {
    async list(access, passengerId) {
      await canRead(access, passengerId);
      const scope = companyScopeOf(access);
      const today = await routeEditor.todayIn(scope);
      return { absences: (await absences.listFrom(scope, passengerId, today)).map(toDto) };
    },

    async create(access, passengerId, { startDate, endDate = startDate, direction }) {
      const scope = companyScopeOf(access);
      const passenger = await familyAccess.guarded(access, passengerId);
      if (passenger.status === 'INACTIVE') throw passengerInactive();
      if (startDate < (await routeEditor.todayIn(scope))) throw invalid('startDate', absenceServiceMessages.pastStart);
      const created = await transactions.run(async (tx) => {
        const absence = await absences.create(
          scope,
          {
            passengerId,
            startDate,
            endDate,
            direction,
            source: isAdmin(access) ? 'COMPANY' : 'FAMILY',
            createdBy: access.userId,
            createdAt: clock(),
          },
          tx,
        );
        await changeLog.record(record(access, null, absence), tx);
        return absence;
      });
      return toDto(created);
    },

    async shorten(access, passengerId, id, { endDate }) {
      const { scope, today, absence } = await current(access, passengerId, id);
      if (endDate >= absence.endDate) throw invalid('endDate', absenceServiceMessages.longer);
      if (endDate < today || endDate < absence.startDate) throw invalid('endDate', absenceServiceMessages.tooShort);
      const after = { ...absence, endDate };
      await transactions.run(async (tx) => {
        await absences.setEndDate(scope, id, endDate, tx);
        await changeLog.record(record(access, absence, after), tx);
      });
      return toDto(after);
    },

    async cancel(access, passengerId, id) {
      const { scope, today, absence } = await current(access, passengerId, id);
      await transactions.run(async (tx) => {
        if (absence.startDate < today) {
          // Los días que ya pasaron quedan para la asistencia (H-03): se corta en ayer.
          const endDate = addDays(today, -1);
          await absences.setEndDate(scope, id, endDate, tx);
          await changeLog.record(record(access, absence, { ...absence, endDate }), tx);
        } else {
          await absences.cancel(scope, id, clock(), tx);
          await changeLog.record(record(access, absence, null), tx);
        }
      });
    },
  };
}
