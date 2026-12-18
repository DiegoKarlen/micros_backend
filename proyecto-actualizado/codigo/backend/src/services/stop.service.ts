import type { CreateStopRequest, RouteDetail, SetStopOrderRequest, UpdateStopRequest } from '@micros/shared';
import type { Clock } from '../lib/clock';
import { addMinutes, minutesBetween } from '../lib/dates';
import { AppError } from '../lib/errors';
import { round6 } from '../lib/places';
import type { Point } from '../lib/route-distances';
import { endsOf, insertStop } from '../lib/route-plan';
import type { RouteRecord, RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';
import { companyScopeOf, type Access } from './permission.service';
import { invalid, routeMessages, stopOf, type RouteEditor } from './route-editor';

/**
 * StopService (doc 8, módulo 11): el orden de las paradas y las que la empresa crea o mueve a mano
 * (R-01, R-06, R-16). Las demás salen solas de los domicilios (route-stops).
 */
export interface StopService {
  setStopOrder(access: Access, id: bigint, input: SetStopOrderRequest): Promise<RouteDetail>;
  createStop(access: Access, id: bigint, input: CreateStopRequest): Promise<RouteDetail>;
  updateStop(access: Access, id: bigint, stopId: bigint, input: UpdateStopRequest): Promise<RouteDetail>;
  /** Solo una vacía. */
  removeStop(access: Access, id: bigint, stopId: bigint): Promise<RouteDetail>;
}

export function createStopService(deps: {
  routes: RouteRepository;
  routeEditor: RouteEditor;
  transactions: Transactions;
  clock: Clock;
}): StopService {
  const { routes, transactions, clock } = deps;
  const { find, detail, edit, record } = deps.routeEditor;

  return {
    setStopOrder(access, id, { stopIds }) {
      const scope = companyScopeOf(access);
      const order = stopIds.map(BigInt);
      return edit(access, id, async (route, tx, copy) => {
        // La vuelta se da vuelta sola, en edit.
        if (copy) return;
        const same = new Set(order).size === order.length && order.length === route.stops.length;
        if (!same || !route.stops.every((stop) => order.includes(stop.id))) {
          throw invalid({ stopIds: routeMessages.order });
        }
        await routes.setStopOrder(scope, route.id, order, tx);
        return { newPath: true };
      });
    },

    createStop(access, id, { passengerIds, name, addressLine, lat, lng }) {
      const scope = companyScopeOf(access);
      const ids = passengerIds.map(BigInt);
      const work = async (route: RouteRecord, tx: Tx) => {
        const fields = ids.flatMap((one, index) =>
          route.stops.some((stop) => stop.passengers.some((passenger) => passenger.id === one))
            ? []
            : [[`passengerIds.${index}`, routeMessages.notOnRoute]],
        );
        if (fields.length > 0) throw invalid(Object.fromEntries(fields));
        const place = { name, addressLine, lat: round6(lat), lng: round6(lng) };
        const ends = endsOf(route.direction, route.destinations);
        const data = { ...place, manual: true, sortOrder: route.stops.length + 1 };
        const stopId = await routes.createStop(scope, route.id, data, clock(), tx);
        // Los que suben ahí dejan la parada de su casa (R-16).
        for (const stop of route.stops) {
          for (const { id: passengerId, addressId } of stop.passengers.filter((one) => ids.includes(one.id))) {
            await routes.unlinkPassenger(scope, stop.id, { passengerId, addressId }, tx);
            await routes.linkPassenger(scope, stopId, { passengerId, addressId }, tx);
          }
          if (stop.passengers.length > 0 && stop.passengers.every((one) => ids.includes(one.id))) {
            await routes.removeStop(scope, stop.id, tx);
          }
        }
        const left = (await routes.findById(scope, route.id, tx))!.stops.filter((stop) => stop.id !== stopId);
        const order = insertStop<Point & { id: bigint }>(
          left,
          { id: stopId, lat: place.lat, lng: place.lng },
          ends,
        ).map((stop) => stop.id);
        await routes.setStopOrder(scope, route.id, order, tx);
        return { newPath: true };
      };
      return edit(access, id, work, false);
    },

    async updateStop(access, id, stopId, { name, location, estimatedTime }) {
      const scope = companyScopeOf(access);
      const { departureTime } = await find(access, id);
      const minutes = estimatedTime === undefined ? 0 : minutesBetween(departureTime, estimatedTime);
      if (minutes < 0) throw invalid({ estimatedTime: routeMessages.stopTime });
      const work = async (current: RouteRecord, tx: Tx) => {
        stopOf(current, stopId);
        const place = location && {
          addressLine: location.addressLine,
          lat: round6(location.lat),
          lng: round6(location.lng),
          manual: true,
        };
        await routes.updateStop(scope, stopId, { ...(name !== undefined && { name }), ...place }, tx);
        return { newPath: location !== undefined };
      };
      const changed = await edit(access, id, work, false);
      if (estimatedTime === undefined) return changed;
      // La hora a mano va después de calcular las demás (R-06).
      await transactions.run(async (tx) => {
        await routes.lock(scope, id, tx);
        const stop = stopOf((await routes.findById(scope, id, tx))!, stopId);
        await routes.updateStop(scope, stopId, { minutesFromDeparture: minutes }, tx);
        const entry = (time: string) => ({ stopId: stopId.toString(), estimatedTime: time });
        const before = entry(addMinutes(departureTime, stop.minutesFromDeparture));
        await record(access, id, { action: 'UPDATE', before, after: entry(estimatedTime) }, tx);
      });
      return detail(access, id);
    },

    removeStop(access, id, stopId) {
      const scope = companyScopeOf(access);
      const work = async (route: RouteRecord, tx: Tx) => {
        if (stopOf(route, stopId).passengers.length > 0) {
          throw new AppError(409, 'STOP_NOT_EMPTY', routeMessages.stopNotEmpty);
        }
        await routes.removeStop(scope, stopId, tx);
        return { newPath: true };
      };
      return edit(access, id, work, false);
    },
  };
}
