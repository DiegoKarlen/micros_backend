import type {
  Absence,
  AbsenceList,
  Attendance,
  AttendanceQuery,
  CreateAbsenceRequest,
  CreateAbsenceResponse,
  UpdateAbsenceRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays } from '../lib/dates';
import { AppError, messages, notFound } from '../lib/errors';
import type { AbsenceRecord, AbsenceRepository } from '../repositories/absence.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { Tx } from '../repositories/transaction';
import type { TripPassengerRecord, TripRecord, TripRepository } from '../repositories/trip.repository';
import type { Transactions } from '../repositories/transaction';
import type { CompanyScope } from '../repositories/company-scope';
import type { ChangeLogService } from './change-log.service';
import { isAdmin, passengerInactive, type FamilyAccess } from './family-access';
import type { NotificationService } from './notification.service';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteEditor } from './route-editor';

export const absenceServiceMessages = {
  pastStart: 'Elegí una fecha desde hoy en adelante.',
  longer: 'Para acortarla, elegí una fecha hasta anterior a la que tiene.',
  tooShort: 'La fecha hasta no puede ser anterior a hoy ni a la fecha desde.',
  tooLate: 'Ya es tarde para hoy: el micro pasó por la parada anterior. El conductor lo resuelve en la parada.',
  lateToday: 'Hoy ya es tarde: el conductor lo resuelve en la parada. Los otros días quedan como avisaste.',
} as const;

/** «hoy», «mañana», «el 18/12» o «del 18/12 al 20/12». */
export function daysText(startDate: string, endDate: string, today: string): string {
  const short = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  if (startDate !== endDate) return `del ${short(startDate)} al ${short(endDate)}`;
  if (startDate === today) return 'hoy';
  if (startDate === addDays(today, 1)) return 'mañana';
  return `el ${short(startDate)}`;
}

/** El aviso al conductor (N-08). */
export const absenceNoticeTexts = {
  absent: (name: string, days: string) => `${name} no viaja ${days}`,
  riding: (name: string, days: string) => `${name} sí viaja ${days}`,
};

type Direction = 'OUTBOUND' | 'RETURN';
const directionsOf = (direction: AbsenceRecord['direction']): Direction[] =>
  direction === 'BOTH' ? ['OUTBOUND', 'RETURN'] : [direction];

/**
 * Si lo de hoy todavía se puede avisar o cancelar en ese viaje (RN-46): hasta que el micro hace la
 * parada anterior a la suya, que es donde sube (su casa en la ida, su destino en la vuelta). Si es la
 * primera, hasta que sale el viaje. Una parada está hecha con «Llegué a» o «Salí de» (un destino), o
 * cuando el conductor ya marcó a alguien ahí (una casa).
 */
export function stillOpen(trip: TripRecord, one: TripPassengerRecord): boolean {
  const outbound = trip.direction === 'OUTBOUND';
  const pickup = trip.stops.findIndex((stop) => stop.id === (outbound ? one.homeStopId : one.destinationStopId));
  if (pickup === 0) return false;
  const previous = trip.stops[pickup - 1]!;
  if (previous.type === 'DESTINATION') return (outbound ? previous.arrivedAt : previous.departedAt) === null;
  return !trip.passengers.some(
    (other) => other.homeStopId === previous.id && ['BOARDED', 'NO_SHOW'].includes(other.status),
  );
}

/** AbsenceService (doc 8, módulo 9): «No viaja» hoy, mañana o un rango (F-11, R-11, RN-46). */
export interface AbsenceService {
  /** Las que siguen desde hoy. La familia, la empresa y el conductor del chico. */
  list(access: Access, passengerId: bigint): Promise<AbsenceList>;
  /** Con el viaje de hoy en curso, lo deja «No viaja» si todavía está a tiempo (RN-46). */
  create(access: Access, passengerId: bigint, input: CreateAbsenceRequest): Promise<CreateAbsenceResponse>;
  /** Acorta un rango (F-11). */
  shorten(access: Access, passengerId: bigint, id: bigint, input: UpdateAbsenceRequest): Promise<Absence>;
  /**
   * «Sí viaja»: la cancela. Si ya empezó, quedan los días que pasaron (H-03) y se corta en ayer. Con
   * el viaje de hoy en curso y a tiempo, vuelve a quedar pendiente en su parada (RN-46).
   */
  cancel(access: Access, passengerId: bigint, id: bigint): Promise<void>;
  /** La asistencia en un período: en qué viajes subió, no estaba o no viajaba, y sus ausencias (H-03). */
  attendance(access: Access, passengerId: bigint, query: AttendanceQuery): Promise<Attendance>;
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
  routes: RouteRepository;
  trips: TripRepository;
  familyAccess: FamilyAccess;
  routeEditor: RouteEditor;
  transactions: Transactions;
  changeLog: ChangeLogService;
  notifications: NotificationService;
  clock: Clock;
}): AbsenceService {
  const { absences, routes, trips, familyAccess, routeEditor, transactions, changeLog, notifications, clock } = deps;

  /**
   * Le avisa al conductor de cada recorrido activo del chico en esos sentidos (N-08, RN-46). Después de la transacción: si falla, la ausencia igual queda.
   */
  async function tellDrivers(
    access: Access,
    passenger: { id: bigint; firstName: string },
    absence: Pick<AbsenceRecord, 'direction'>,
    title: string,
  ) {
    const scope = companyScopeOf(access);
    for (const routeId of await routes.idsOfPassengers(scope, [passenger.id])) {
      const route = (await routes.findById(scope, routeId))!;
      const driverId = route.driver?.id;
      if (route.status !== 'ACTIVE' || !directionsOf(absence.direction).includes(route.direction)) continue;
      if (driverId === undefined) continue;
      await notifications.notify(scope, {
        type: 'ABSENCE',
        userIds: [driverId],
        title,
        body: route.name,
        passengerId: passenger.id,
        data: { passengerId: passenger.id.toString(), routeId: route.id.toString() },
      });
    }
  }

  /** La familia y la empresa como siempre; el conductor, solo los chicos de sus recorridos. */
  async function canRead(access: Access, passengerId: bigint) {
    const scope = companyScopeOf(access);
    // Quien maneja un recorrido del chico es su conductor activo (RN-09): no hace falta mirar el rol.
    for (const routeId of await routes.idsOfPassengers(scope, [passengerId])) {
      if ((await routes.findById(scope, routeId))!.driver?.id === access.userId) return;
    }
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

  /**
   * Lo de hoy en los viajes del pasajero: los en curso a tiempo pasan de `from` a `to`. Devuelve los
   * sentidos en los que ya es tarde: un viaje en curso que pasó la parada anterior, o uno ya cerrado.
   */
  async function applyToday(
    scope: CompanyScope,
    passengerId: bigint,
    today: string,
    directions: Direction[],
    change: { from: 'PENDING' | 'NOT_RIDING'; to: 'PENDING' | 'NOT_RIDING'; unless?: Set<Direction> },
    tx: Tx,
  ) {
    const late = new Set<Direction>();
    for (const found of await trips.findForPassenger(scope, passengerId, today)) {
      if (!directions.includes(found.direction)) continue;
      if (found.status !== 'IN_PROGRESS') {
        late.add(found.direction);
        continue;
      }
      await trips.lock(scope, found.id, tx);
      const trip = (await trips.findById(scope, found.id, tx))!;
      const one = trip.passengers.find((item) => item.passenger.id === passengerId)!;
      // Ya lo marcó el conductor (subió, no estaba): eso no cambia.
      if (one.status !== change.from && one.status !== change.to) late.add(trip.direction);
      if (one.status !== change.from) continue;
      if (!stillOpen(trip, one)) late.add(trip.direction);
      else if (!change.unless?.has(trip.direction)) {
        await trips.saveMarks(scope, trip.id, [], [{ id: one.id, status: change.to }], tx);
      }
    }
    return late;
  }

  /** Si es solo de hoy y en todos sus sentidos ya es tarde, no hay nada que avisar: 409. */
  const tooLateIfOnlyToday = (
    absence: Pick<AbsenceRecord, 'startDate' | 'endDate' | 'direction'>,
    today: string,
    late: Set<Direction>,
  ) => {
    if (
      absence.startDate === today &&
      absence.endDate === today &&
      directionsOf(absence.direction).every((one) => late.has(one))
    ) {
      throw new AppError(409, 'ABSENCE_TOO_LATE', absenceServiceMessages.tooLate);
    }
  };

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
    async attendance(access, passengerId, { from, to }) {
      const scope = companyScopeOf(access);
      // La matriz deja pasar solo a la empresa; un pasajero de otra empresa es 404 (RN-08).
      await familyAccess.passenger(access, passengerId);
      const [rows, ranges] = await Promise.all([
        trips.attendanceOf(scope, passengerId, from, to),
        absences.listBetween(scope, passengerId, from, to),
      ]);
      const count = (...statuses: string[]) => rows.filter((row) => statuses.includes(row.passengerStatus)).length;
      return {
        trips: rows.map(({ id, route, date, direction, status, passengerStatus }) => ({
          id: id.toString(),
          route: { id: route.id.toString(), name: route.name },
          date,
          direction,
          tripStatus: status,
          status: passengerStatus,
        })),
        absences: ranges.map(toDto),
        totals: {
          boarded: count('BOARDED', 'DROPPED_OFF'),
          noShow: count('NO_SHOW'),
          notRiding: count('NOT_RIDING'),
          unmarked: count('PENDING'),
        },
      };
    },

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
      const today = await routeEditor.todayIn(scope);
      if (startDate < today) throw invalid('startDate', absenceServiceMessages.pastStart);
      let late = new Set<Direction>();
      const created = await transactions.run(async (tx) => {
        if (startDate === today) {
          late = await applyToday(
            scope,
            passengerId,
            today,
            directionsOf(direction),
            { from: 'PENDING', to: 'NOT_RIDING' },
            tx,
          );
          tooLateIfOnlyToday({ startDate, endDate, direction }, today, late);
        }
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
      await tellDrivers(
        access,
        passenger,
        created,
        absenceNoticeTexts.absent(passenger.firstName, daysText(startDate, endDate, today)),
      );
      return { ...toDto(created), notice: late.size > 0 ? absenceServiceMessages.lateToday : null };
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
      const { scope, passenger, today, absence } = await current(access, passengerId, id);
      await transactions.run(async (tx) => {
        // Una que empieza otro día no cambia nada hoy: si está «No viaja», es por otra ausencia de hoy.
        // Otra ausencia de hoy en ese sentido lo sigue dejando «No viaja».
        const others = (await absences.listFrom(scope, passengerId, today)).filter(
          (other) => other.id !== absence.id && other.startDate <= today,
        );
        const unless = new Set(others.flatMap((other) => directionsOf(other.direction)));
        const late = await applyToday(
          scope,
          passengerId,
          today,
          directionsOf(absence.direction),
          { from: 'NOT_RIDING', to: 'PENDING', unless },
          tx,
        );
        tooLateIfOnlyToday(absence, today, late);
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
      // Desde hoy, lo que quedaba de la ausencia.
      const from = absence.startDate < today ? today : absence.startDate;
      const days = daysText(from, absence.endDate, today);
      await tellDrivers(access, passenger, absence, absenceNoticeTexts.riding(passenger.firstName, days));
    },
  };
}
