import type {
  AddressByDateList,
  CreateAddressByDateRequest,
  CreateAddressByDateResponse,
  SetWeeklyPlanRequest,
  WeeklyPlan,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addDays } from '../lib/dates';
import { AppError, messages, notFound } from '../lib/errors';
import type { AddressByDateRecord, AddressByDateRepository } from '../repositories/address-by-date.repository';
import type { AddressRepository } from '../repositories/address.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { Transactions } from '../repositories/transaction';
import type { TripRepository } from '../repositories/trip.repository';
import type { DestinationRepository } from '../repositories/destination.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { NewWeeklyPlanEntry, WeeklyPlanEntry, WeeklyPlanRepository } from '../repositories/weekly-plan.repository';
import type { ChangeLogService } from './change-log.service';
import { passengerInactive, type FamilyAccess } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteEditor } from './route-editor';
import type { RouteStops } from './route-stops';

export const weeklyPlanMessages = {
  address: 'Elegí un domicilio de la familia que la empresa ya haya aceptado.',
  destination: 'Elegí un destino activo de la empresa.',
  pastStart: 'Elegí una fecha desde hoy en adelante.',
  tooLate: 'El viaje de hoy ya empezó: hoy no se puede cambiar el domicilio.',
  lateToday: 'El viaje de hoy ya empezó: hoy queda como estaba. Los otros días quedan con el domicilio que elegiste.',
} as const;

type Direction = 'OUTBOUND' | 'RETURN';

/** WeeklyPlanService (doc 8, módulo 9): qué domicilio y destino usa cada día y sentido (R-09, RN-24). */
export interface WeeklyPlanService {
  get(access: Access, passengerId: bigint): Promise<WeeklyPlan>;
  /** Lo carga o lo reemplaza entero (R-09, F-16, E-13). */
  replace(access: Access, passengerId: bigint, input: SetWeeklyPlanRequest): Promise<WeeklyPlan>;
  /** Los cambios de domicilio por fecha desde hoy (F-19). La familia, la empresa y el conductor del chico. */
  listByDate(access: Access, passengerId: bigint): Promise<AddressByDateList>;
  /**
   * Otro domicilio ya aceptado para uno o varios días y sentido, sin aprobación (F-19, RN-27). Reemplaza
   * lo que hubiera para ese día y sentido. Hoy, solo si el viaje de ese sentido todavía no empezó.
   */
  createByDate(
    access: Access,
    passengerId: bigint,
    input: CreateAddressByDateRequest,
  ): Promise<CreateAddressByDateResponse>;
  /** Lo cancela, hasta que empieza el viaje de ese día (F-19). */
  cancelByDate(access: Access, passengerId: bigint, id: bigint): Promise<void>;
}

const byDateDto = ({ address, ...change }: AddressByDateRecord) => ({
  ...change,
  id: change.id.toString(),
  passengerId: change.passengerId.toString(),
  address: { ...address, id: address.id.toString() },
  createdAt: change.createdAt.toISOString(),
});

const byDateLogged = ({ date, direction, address }: AddressByDateRecord) => ({
  date,
  direction,
  addressId: address.id.toString(),
});

const invalid = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', messages.validation, { [field]: message });

const toDto = (entries: WeeklyPlanEntry[]): WeeklyPlan => ({
  entries: entries.map(({ address, destination, ...entry }) => ({
    ...entry,
    address: { ...address, id: address.id.toString() },
    destination: { ...destination, id: destination.id.toString() },
  })),
});

/** Lo que se guarda en el registro de cambios: cada día, con sus ids. */
const logged = (entries: WeeklyPlanEntry[]) => ({
  entries: entries.map(({ weekday, direction, address, destination }) => ({
    weekday,
    direction,
    addressId: address.id.toString(),
    destinationId: destination.id.toString(),
  })),
});

export function createWeeklyPlanService(deps: {
  weeklyPlans: WeeklyPlanRepository;
  addresses: AddressRepository;
  destinations: DestinationRepository;
  familyAccess: FamilyAccess;
  routes: RouteRepository;
  routeStops: RouteStops;
  changeLog: ChangeLogService;
  addressesByDate: AddressByDateRepository;
  trips: TripRepository;
  routeEditor: RouteEditor;
  transactions: Transactions;
  clock: Clock;
}): WeeklyPlanService {
  const { weeklyPlans, addresses, destinations, familyAccess, routes, routeStops, changeLog } = deps;
  const { addressesByDate, trips, routeEditor, transactions, clock } = deps;

  /** Los sentidos en los que el viaje de hoy del pasajero ya empezó: hoy ya no se cambian (F-19). */
  const startedToday = async (scope: CompanyScope, passengerId: bigint, today: string) =>
    new Set((await trips.findForPassenger(scope, passengerId, today)).map((trip) => trip.direction));

  const byDateRecord = (access: Access, change: AddressByDateRecord, action: 'CREATE' | 'DEACTIVATE') => ({
    companyId: companyScopeOf(access).companyId,
    userId: access.userId,
    entity: 'address_by_date',
    entityId: change.id,
    passengerId: change.passengerId,
    action,
    before: action === 'CREATE' ? null : byDateLogged(change),
    after: action === 'CREATE' ? byDateLogged(change) : null,
  });

  return {
    async get(access, passengerId) {
      await familyAccess.guarded(access, passengerId);
      return toDto(await weeklyPlans.list(companyScopeOf(access), passengerId));
    },

    async replace(access, passengerId, input) {
      const scope = companyScopeOf(access);
      const passenger = await familyAccess.guarded(access, passengerId);
      if (passenger.status === 'INACTIVE') throw passengerInactive();
      const saved = await routeStops.keepingTimes(scope, async (tx) => {
        const familyAddresses = await addresses.listByFamily(scope, passenger.familyId, tx);
        const usable = new Set(familyAddresses.filter((one) => one.status === 'ACCEPTED').map((one) => one.id));
        const fields: Record<string, string> = {};
        const entries: NewWeeklyPlanEntry[] = [];
        for (const [index, { weekday, direction, ...ids }] of input.entries.entries()) {
          const addressId = BigInt(ids.addressId);
          if (!usable.has(addressId)) fields[`entries.${index}.addressId`] = weeklyPlanMessages.address;
          // Sin destino vale el del pasajero, que puede seguir usando aunque se haya desactivado (18/12).
          const destinationId = ids.destinationId === undefined ? passenger.destination.id : BigInt(ids.destinationId);
          if (destinationId !== passenger.destination.id) {
            const destination = await destinations.findById(scope, destinationId, tx);
            if (!destination?.active) fields[`entries.${index}.destinationId`] = weeklyPlanMessages.destination;
          }
          entries.push({ weekday, direction, addressId, destinationId });
        }
        if (Object.keys(fields).length > 0) {
          throw new AppError(400, 'VALIDATION_ERROR', messages.validation, fields);
        }
        const before = await weeklyPlans.list(scope, passengerId, tx);
        await weeklyPlans.replace(scope, passengerId, entries, tx);
        const after = await weeklyPlans.list(scope, passengerId, tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'weekly_plan',
            // El plan son varias filas que se reemplazan: se identifica por su pasajero.
            entityId: passengerId,
            passengerId,
            action: 'UPDATE',
            before: logged(before),
            after: logged(after),
          },
          tx,
        );
        // Sus paradas salen del plan: se acomodan al nuevo (R-02, R-15).
        const moved = await routeStops.arrange(scope, await routes.idsOfPassengers(scope, [passengerId], tx), tx);
        return { result: after, moved };
      });
      return toDto(saved);
    },

    async listByDate(access, passengerId) {
      const scope = companyScopeOf(access);
      // Quien maneja un recorrido del chico es su conductor activo (RN-09), como en las ausencias.
      let driver = false;
      for (const routeId of await routes.idsOfPassengers(scope, [passengerId])) {
        driver ||= (await routes.findById(scope, routeId))!.driver?.id === access.userId;
      }
      if (!driver) await familyAccess.guarded(access, passengerId);
      const today = await routeEditor.todayIn(scope);
      return { changes: (await addressesByDate.listFrom(scope, passengerId, today)).map(byDateDto) };
    },

    async createByDate(access, passengerId, { startDate, endDate = startDate, direction, addressId }) {
      const scope = companyScopeOf(access);
      const passenger = await familyAccess.guarded(access, passengerId);
      if (passenger.status === 'INACTIVE') throw passengerInactive();
      const today = await routeEditor.todayIn(scope);
      if (startDate < today) throw invalid('startDate', weeklyPlanMessages.pastStart);
      const address = await addresses.findById(scope, BigInt(addressId));
      if (address?.familyId !== passenger.familyId || address.status !== 'ACCEPTED') {
        throw invalid('addressId', weeklyPlanMessages.address);
      }
      const directions: Direction[] = direction === 'BOTH' ? ['OUTBOUND', 'RETURN'] : [direction];
      const started = startDate === today ? await startedToday(scope, passengerId, today) : new Set<Direction>();
      const late = directions.filter((one) => started.has(one));
      if (startDate === endDate && late.length === directions.length) {
        throw new AppError(409, 'ADDRESS_BY_DATE_TOO_LATE', weeklyPlanMessages.tooLate);
      }
      const created = await transactions.run(async (tx) => {
        const existing = await addressesByDate.listFrom(scope, passengerId, startDate, tx);
        const saved: AddressByDateRecord[] = [];
        for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
          for (const one of directions) {
            if (date === today && started.has(one)) continue;
            // Lo nuevo reemplaza lo que había para ese día y sentido.
            for (const replaced of existing.filter((old) => old.date === date && old.direction === one)) {
              await addressesByDate.cancel(scope, replaced.id, clock(), tx);
              await changeLog.record(byDateRecord(access, replaced, 'DEACTIVATE'), tx);
            }
            const change = await addressesByDate.create(
              scope,
              {
                passengerId,
                date,
                direction: one,
                addressId: address.id,
                createdBy: access.userId,
                createdAt: clock(),
              },
              tx,
            );
            await changeLog.record(byDateRecord(access, change, 'CREATE'), tx);
            saved.push(change);
          }
        }
        return saved;
      });
      return {
        changes: created.map(byDateDto),
        notice: late.length > 0 ? weeklyPlanMessages.lateToday : null,
      };
    },

    async cancelByDate(access, passengerId, id) {
      const scope = companyScopeOf(access);
      await familyAccess.guarded(access, passengerId);
      const today = await routeEditor.todayIn(scope);
      const change = await addressesByDate.find(scope, passengerId, id);
      if (!change || change.date < today) throw notFound();
      if (change.date === today && (await startedToday(scope, passengerId, today)).has(change.direction)) {
        throw new AppError(409, 'ADDRESS_BY_DATE_TOO_LATE', weeklyPlanMessages.tooLate);
      }
      await transactions.run(async (tx) => {
        await addressesByDate.cancel(scope, id, clock(), tx);
        await changeLog.record(byDateRecord(access, change, 'DEACTIVATE'), tx);
      });
    },
  };
}
