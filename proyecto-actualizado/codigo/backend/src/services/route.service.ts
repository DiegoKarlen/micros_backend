import type {
  CreateRouteRequest,
  ListRoutesQuery,
  RouteDetail,
  RouteList,
  SetRouteDestinationsRequest,
  UpdateRouteRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError } from '../lib/errors';
import type { CompanyScope } from '../repositories/company-scope';
import type { DestinationRepository } from '../repositories/destination.repository';
import type { RouteChanges, RouteRecord, RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import type { VehicleRepository } from '../repositories/vehicle.repository';
import { isAdmin } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import { invalid, logged, routeMessages, toRouteDto, type RouteEditor } from './route-editor';

/** Con qué arranca un borrador (UX-11). */
const DRAFT_WEEKDAYS = [1, 2, 3, 4, 5];
const DRAFT_DEPARTURE = { OUTBOUND: '07:00', RETURN: '12:00' } as const;

/**
 * RouteService (doc 8, módulo 11): los recorridos de la empresa, desde el borrador del asistente hasta
 * su edición (R-04 a R-07, R-12, R-17).
 */
export interface RouteService {
  /** La empresa ve todos; el conductor, los suyos (R-17). */
  list(access: Access, query: ListRoutesQuery): Promise<RouteList>;
  get(access: Access, id: bigint): Promise<RouteDetail>;
  /** Crea un borrador; con roundTrip, la ida y la vuelta enlazadas. Devuelve la ida (R-04, R-05). */
  create(access: Access, input: CreateRouteRequest): Promise<RouteDetail>;
  update(access: Access, id: bigint, input: UpdateRouteRequest): Promise<RouteDetail>;
  setDestinations(access: Access, id: bigint, input: SetRouteDestinationsRequest): Promise<RouteDetail>;
  /** Pasa el borrador a activo (R-04). */
  confirm(access: Access, id: bigint): Promise<RouteDetail>;
  /** Lo activa o lo desactiva (R-17). Sin cambio, no hace nada. */
  setActive(access: Access, id: bigint, active: boolean): Promise<RouteDetail>;
  /** Lo borra, si nunca tuvo viajes (RN-32). */
  delete(access: Access, id: bigint): Promise<void>;
}

export function createRouteService(deps: {
  routes: RouteRepository;
  routeEditor: RouteEditor;
  destinations: DestinationRepository;
  vehicles: VehicleRepository;
  transactions: Transactions;
  clock: Clock;
}): RouteService {
  const { routes, destinations, vehicles, transactions, clock } = deps;
  const { find, detail, edit, draftReturnOf, record } = deps.routeEditor;

  /** El vehículo y el conductor tienen que ser activos de la empresa; puede seguir con los que tenía (R-07). */
  async function checkDefaults(scope: CompanyScope, route: RouteRecord, changes: RouteChanges, tx: Tx) {
    const { vehicleId, driverId } = changes;
    const fields: Record<string, string> = {};
    if (vehicleId && vehicleId !== route.vehicle?.id && !(await vehicles.findById(scope, vehicleId, tx))?.active) {
      fields.vehicleId = routeMessages.vehicle;
    }
    if (driverId && driverId !== route.driver?.id && !(await vehicles.isActiveDriver(scope, driverId, tx))) {
      fields.driverId = routeMessages.driver;
    }
    if (Object.keys(fields).length > 0) throw invalid(fields);
  }

  const missingIn = (route: RouteRecord) => {
    const { missing } = routeMessages;
    return {
      ...(route.destinations.length === 0 && { destinations: missing.destinations }),
      ...(route.stops.every((stop) => stop.passengers.length === 0) && { passengers: missing.passengers }),
      ...(!route.vehicle && { vehicleId: missing.vehicleId }),
      ...(!route.driver && { driverId: missing.driverId }),
    };
  };

  return {
    async list(access, { status, destinationId, driverId, weekday, page, pageSize }) {
      const chosen = driverId === undefined ? undefined : BigInt(driverId);
      const { data, total } = await routes.list(companyScopeOf(access), {
        status,
        destinationId: destinationId === undefined ? undefined : BigInt(destinationId),
        driverId: isAdmin(access) ? chosen : access.userId,
        weekday,
        page,
        pageSize,
      });
      return { data: data.map(toRouteDto), total };
    },

    get: detail,

    async create(access, { name, roundTrip, direction }) {
      const scope = companyScopeOf(access);
      const id = await transactions.run(async (tx) => {
        const draft = async (way: 'OUTBOUND' | 'RETURN', title: string) => {
          const data = { name: title, direction: way, weekdays: DRAFT_WEEKDAYS, departureTime: DRAFT_DEPARTURE[way] };
          const created = await routes.create(scope, data, clock(), tx);
          const after = logged((await routes.findById(scope, created, tx))!);
          await record(access, created, { action: 'CREATE', after }, tx);
          return created;
        };
        if (!roundTrip) return draft(direction, name);
        const outbound = await draft('OUTBOUND', `${name} (ida)`);
        const back = await draft('RETURN', `${name} (vuelta)`);
        await routes.update(scope, outbound, { pairedRouteId: back }, tx);
        await routes.update(scope, back, { pairedRouteId: outbound }, tx);
        return outbound;
      });
      return detail(access, id);
    },

    update(access, id, { name, weekdays, departureTime, vehicleId, driverId, wizardStep }) {
      const scope = companyScopeOf(access);
      // Lo que comparten la ida y la vuelta; el nombre, la hora y el paso son de cada una.
      const shared = {
        ...(weekdays && { weekdays }),
        ...(vehicleId !== undefined && { vehicleId: vehicleId === null ? null : BigInt(vehicleId) }),
        ...(driverId !== undefined && { driverId: driverId === null ? null : BigInt(driverId) }),
      };
      const own = {
        ...(name !== undefined && { name }),
        ...(departureTime !== undefined && { departureTime }),
      };
      return edit(access, id, async (route, tx, copy) => {
        await checkDefaults(scope, route, shared, tx);
        // El paso es del asistente: un recorrido confirmado no lo lleva.
        const step = wizardStep !== undefined && route.status === 'DRAFT' && { wizardStep };
        await routes.update(scope, route.id, copy ? shared : { ...shared, ...own, ...step }, tx);
      });
    },

    setDestinations(access, id, input) {
      const scope = companyScopeOf(access);
      return edit(access, id, async (route, tx, copy) => {
        const fields: Record<string, string> = {};
        const list = [];
        for (const [index, { destinationId, ...times }] of input.destinations.entries()) {
          const chosen = BigInt(destinationId);
          // Puede seguir con uno que ya tenía, aunque se haya desactivado.
          const known = route.destinations.some((destination) => destination.id === chosen);
          if (!known && !(await destinations.findById(scope, chosen, tx))?.active) {
            fields[`destinations.${index}.destinationId`] = routeMessages.destination;
          }
          list.push({ destinationId: chosen, ...times });
        }
        if (Object.keys(fields).length > 0) throw invalid(fields);
        await routes.setDestinations(scope, route.id, copy ? list.reverse() : list, tx);
        return { newPath: true };
      });
    },

    confirm(access, id) {
      const scope = companyScopeOf(access);
      return edit(access, id, async (route, tx, copy) => {
        if (route.status !== 'DRAFT') throw new AppError(409, 'ROUTE_NOT_DRAFT', routeMessages.notDraft);
        const missing = Object.entries(missingIn(route));
        if (missing.length > 0) {
          const fields = missing.map(([field, message]) => [copy ? `return.${field}` : field, message]);
          throw new AppError(409, 'ROUTE_INCOMPLETE', routeMessages.incomplete, Object.fromEntries(fields));
        }
        await routes.update(scope, route.id, { status: 'ACTIVE', wizardStep: null }, tx);
      });
    },

    setActive(access, id, active) {
      const scope = companyScopeOf(access);
      return edit(access, id, async (route, tx) => {
        if (route.status === 'DRAFT') throw new AppError(409, 'ROUTE_DRAFT', routeMessages.draft);
        await routes.update(scope, route.id, { status: active ? 'ACTIVE' : 'INACTIVE' }, tx);
      });
    },

    async delete(access, id) {
      const scope = companyScopeOf(access);
      await find(access, id);
      await transactions.run(async (tx) => {
        await routes.lock(scope, id, tx);
        const route = (await routes.findById(scope, id, tx))!;
        const paired = await draftReturnOf(scope, route, tx);
        for (const one of paired ? [route, paired] : [route]) {
          if (await routes.isUsed(scope, one.id, tx)) throw new AppError(409, 'ROUTE_IN_USE', routeMessages.used);
          await routes.delete(scope, one.id, tx);
          await record(access, one.id, { action: 'DEACTIVATE', before: logged(one), after: { deleted: true } }, tx);
        }
      });
    },
  };
}
