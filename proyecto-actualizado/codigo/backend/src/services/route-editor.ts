import type { Route, RouteDetail } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addMinutes, dateInZone } from '../lib/dates';
import { AppError, messages, notFound } from '../lib/errors';
import { endsOf, peakOf, planDay, reversedOrder } from '../lib/route-plan';
import type { ChangeLogEntry } from '../repositories/change-log.repository';
import type { CompanyScope } from '../repositories/company-scope';
import type { CompanyRepository } from '../repositories/company.repository';
import type { RouteRecord, RouteRepository, StopRecord } from '../repositories/route.repository';
import type { Tx } from '../repositories/transaction';
import type { ChangeLogService } from './change-log.service';
import { isAdmin } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteStops } from './route-stops';

export const routeMessages = {
  destination: 'Elegí un destino activo de la empresa.',
  vehicle: 'Elegí un vehículo activo de la empresa.',
  driver: 'Elegí un conductor activo de la empresa.',
  passenger: 'Elegí un pasajero de la empresa.',
  notAssignable: 'Hay pasajeros que no se pueden sumar. Revisá los marcados.',
  notReady: 'Todavía espera los datos de la familia.',
  doesNotRide: 'No viaja en este recorrido: revisá su destino, sus días y si va a la ida o a la vuelta.',
  notOnRoute: 'Ese pasajero no tiene parada en este recorrido.',
  dates: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
  order: 'Mandá todas las paradas del recorrido, una vez cada una.',
  stopTime: 'La hora de la parada no puede ser antes de la salida.',
  stopNotEmpty: 'En esa parada suben pasajeros. Sacalos del recorrido antes de borrarla.',
  incomplete: 'Al recorrido le faltan datos. Completá los marcados para confirmarlo.',
  missing: {
    destinations: 'Elegí al menos un destino.',
    passengers: 'Sumá al menos un pasajero.',
    vehicleId: 'Elegí el vehículo.',
    driverId: 'Elegí quién maneja.',
  },
  draft: 'Todavía es un borrador. Terminá de armarlo y confirmalo.',
  notDraft: 'Ese recorrido ya está confirmado.',
  used: 'Ese recorrido tiene viajes o mensajes y no se puede borrar. Desactivalo.',
} as const;

/** Qué hace un cambio. `newPath`: cambió por dónde pasa, hay que calcular las horas de nuevo. */
export type RouteWork = (route: RouteRecord, tx: Tx, copy: boolean) => Promise<{ newPath: boolean } | void>;

/**
 * Lo que comparten los services de recorridos (doc 8, módulo 11): buscar uno, mostrarlo entero y
 * cambiarlo. Cada cambio devuelve el recorrido completo, para volver a dibujarlo.
 */
export interface RouteEditor {
  /** Uno de otra empresa no existe para esta; uno de otro conductor, tampoco para él (RN-08). */
  find(access: Access, id: bigint): Promise<RouteRecord>;
  detail(access: Access, id: bigint): Promise<RouteDetail>;
  /**
   * Un cambio del recorrido: lo bloquea, aplica `work` (con `copies`, también en la vuelta si los dos
   * son borrador), acomoda las paradas, deja la fila en el registro (RN-71) y calcula las horas.
   */
  edit(access: Access, id: bigint, work: RouteWork, copies?: boolean): Promise<RouteDetail>;
  /** La vuelta de una ida en borrador: mientras los dos lo son, copia lo que cambia en la ida (R-05). */
  draftReturnOf(scope: CompanyScope, route: RouteRecord, tx: Tx): Promise<RouteRecord | null>;
  /** Deja un cambio en el registro. Con pasajero, es su asignación y queda en su historial (E-09). */
  record(
    access: Access,
    entityId: bigint,
    entry: Pick<ChangeLogEntry, 'action' | 'before' | 'after'>,
    tx: Tx,
    passengerId?: bigint,
  ): Promise<void>;
  /** La fecha de hoy en la empresa. */
  todayIn(scope: CompanyScope): Promise<string>;
}

export const person = ({ id, firstName, lastName }: { id: bigint; firstName: string; lastName: string }) => ({
  id: id.toString(),
  firstName,
  lastName,
});

export const placeOf = ({ name, addressLine, lat, lng }: StopRecord | RouteRecord['destinations'][number]) => ({
  name,
  addressLine,
  lat,
  lng,
});

export const toRouteDto = (route: RouteRecord): Route => ({
  id: route.id.toString(),
  name: route.name,
  direction: route.direction,
  weekdays: route.weekdays,
  departureTime: route.departureTime,
  status: route.status,
  wizardStep: route.wizardStep,
  pairedRouteId: route.pairedRouteId?.toString() ?? null,
  vehicle: route.vehicle && { ...route.vehicle, id: route.vehicle.id.toString() },
  driver: route.driver && person(route.driver),
  destinations: route.destinations.map(({ id, name }) => ({ id: id.toString(), name })),
  passengerCount: route.assignments.length,
  createdAt: route.createdAt.toISOString(),
});

/** Cada uno una vez, aunque suba ahí por dos domicilios. */
const people = (stop: StopRecord) => [...new Map(stop.passengers.map((one) => [one.id, person(one)])).values()];

export const occupancyOf = (route: RouteRecord, peak: number) => {
  const seats = route.vehicle?.seats ?? null;
  return { peak, seats, overCapacity: seats !== null && peak > seats };
};

/** Lo que se guarda en el registro de cambios. */
export const logged = (route: RouteRecord) => ({
  name: route.name,
  direction: route.direction,
  weekdays: route.weekdays,
  departureTime: route.departureTime,
  vehicleId: route.vehicle?.id.toString() ?? null,
  driverId: route.driver?.id.toString() ?? null,
  status: route.status,
  destinations: route.destinations.map(({ id, entryTime, departureTime }) => ({
    id: id.toString(),
    entryTime,
    departureTime,
  })),
  stops: route.stops.map(({ id, name, addressLine }) => ({ id: id.toString(), name, addressLine })),
});

export const invalid = (fields: Record<string, string>) =>
  new AppError(400, 'VALIDATION_ERROR', messages.validation, fields);

export const stopOf = (route: RouteRecord, stopId: bigint) => {
  const stop = route.stops.find((one) => one.id === stopId);
  if (!stop) throw notFound();
  return stop;
};

export function createRouteEditor(deps: {
  routes: RouteRepository;
  routeStops: RouteStops;
  companies: CompanyRepository;
  changeLog: ChangeLogService;
  clock: Clock;
}): RouteEditor {
  const { routes, routeStops, companies, changeLog, clock } = deps;

  async function find(access: Access, id: bigint): Promise<RouteRecord> {
    const route = await routes.findById(companyScopeOf(access), id);
    if (!route || (!isAdmin(access) && route.driver?.id !== access.userId)) throw notFound();
    return route;
  }

  // authorize ya comprobó que la empresa activa existe.
  const todayIn = async (scope: CompanyScope) => dateInZone(clock(), (await companies.findCurrent(scope))!.timeZone);

  async function detail(access: Access, id: bigint): Promise<RouteDetail> {
    const scope = companyScopeOf(access);
    const route = await find(access, id);
    const today = await todayIn(scope);
    const current = route.assignments.filter(({ endDate }) => endDate === null || endDate >= today);
    const travelers = await routes.travelers(
      scope,
      current.map((assignment) => assignment.passenger.id),
    );
    const peak = Math.max(...route.weekdays.map((weekday) => peakOf(planDay(route, travelers, weekday))));
    const placed = new Set(route.stops.flatMap((stop) => stop.passengers.map((passenger) => passenger.id)));
    const at = (minutes: number) => addMinutes(route.departureTime, minutes);
    return {
      ...toRouteDto(route),
      destinations: route.destinations.map((destination) => ({
        id: destination.id.toString(),
        ...placeOf(destination),
        entryTime: destination.entryTime,
        departureTime: destination.departureTime,
        estimatedTime: at(destination.minutesFromDeparture),
      })),
      stops: route.stops.map((stop) => ({
        id: stop.id.toString(),
        ...placeOf(stop),
        manual: stop.manual,
        estimatedTime: at(stop.minutesFromDeparture),
        passengers: people(stop),
      })),
      withoutStop: route.assignments
        .filter(({ passenger }) => !placed.has(passenger.id))
        .map(({ passenger }) => person(passenger)),
      occupancy: occupancyOf(route, peak),
    };
  }

  function record(
    access: Access,
    entityId: bigint,
    entry: Pick<ChangeLogEntry, 'action' | 'before' | 'after'>,
    tx: Tx,
    passengerId?: bigint,
  ) {
    const { companyId } = companyScopeOf(access);
    const entity = passengerId === undefined ? 'route' : 'route_assignment';
    return changeLog.record(
      {
        companyId,
        userId: access.userId,
        entity,
        entityId,
        ...entry,
        ...(passengerId !== undefined && { passengerId }),
      },
      tx,
    );
  }

  async function draftReturnOf(scope: CompanyScope, route: RouteRecord, tx: Tx) {
    if (route.status !== 'DRAFT' || route.direction !== 'OUTBOUND' || route.pairedRouteId === null) return null;
    const paired = (await routes.findById(scope, route.pairedRouteId, tx))!;
    return paired.status === 'DRAFT' ? paired : null;
  }

  async function edit(access: Access, id: bigint, work: RouteWork, copies = true): Promise<RouteDetail> {
    const scope = companyScopeOf(access);
    await find(access, id);
    await routeStops.keepingTimes(scope, async (tx) => {
      await routes.lock(scope, id, tx);
      const route = (await routes.findById(scope, id, tx))!;
      const paired = copies ? await draftReturnOf(scope, route, tx) : null;
      const both = paired ? [route, paired] : [route];
      const moved = new Set<bigint>();
      for (const before of both) {
        const done = await work(before, tx, before === paired);
        const arranged = await routeStops.arrange(scope, [before.id], tx);
        if (done?.newPath || arranged.length > 0) moved.add(before.id);
      }
      const changed = (await routes.findById(scope, id, tx))!;
      if (paired && moved.size > 0) {
        const back = (await routes.findById(scope, paired.id, tx))!;
        const order = reversedOrder(back.stops, changed.stops, endsOf(back.direction, back.destinations));
        await routes.setStopOrder(
          scope,
          back.id,
          order.map((stop) => stop.id),
          tx,
        );
        moved.add(back.id);
      }
      for (const before of both) {
        const after = logged((await routes.findById(scope, before.id, tx))!);
        // Guardar sin cambiar nada no deja fila.
        if (JSON.stringify(after) === JSON.stringify(logged(before))) continue;
        const action = before.status === 'ACTIVE' && after.status === 'INACTIVE' ? 'DEACTIVATE' : 'UPDATE';
        await record(access, before.id, { action, before: logged(before), after }, tx);
      }
      return { result: undefined, moved: [...moved] };
    });
    return detail(access, id);
  }

  return { find, detail, edit, draftReturnOf, record, todayIn };
}
