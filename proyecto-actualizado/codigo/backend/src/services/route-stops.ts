import type { Clock } from '../lib/clock';
import { minutesAlong, type RouteDistances } from '../lib/route-distances';
import { addressesOn, endsOf, inOrder, insertStop, sameStop, type HomeAddress } from '../lib/route-plan';
import type { CompanyScope } from '../repositories/company-scope';
import type { RouteRecord, RouteRepository } from '../repositories/route.repository';
import type { Transactions, Tx } from '../repositories/transaction';

/**
 * Las paradas de un recorrido salen de los domicilios de sus pasajeros (R-02, RN-31). Lo usan todos
 * los services que cambian algo de lo que dependen: el recorrido, el plan, el pasajero o su domicilio.
 */
export interface RouteStops {
  /**
   * Deja cada recorrido con las paradas que le corresponden: suma las que faltan donde menos desvían,
   * mueve las de un domicilio que cambió y saca las que quedaron vacías (RN-32). Devuelve cuáles
   * recorridos cambiaron de camino. Si ya estaban bien, no hace nada.
   */
  arrange(scope: CompanyScope, routeIds: bigint[], tx: Tx): Promise<bigint[]>;
  /**
   * Corre `work` en una transacción y después calcula las horas de los recorridos que cambiaron
   * (`moved`): se le pregunta al mapa afuera, para no tener la base esperando a otro servidor.
   */
  keepingTimes<T>(
    scope: CompanyScope,
    work: (tx: Tx) => Promise<{ result: T; moved?: bigint[] | undefined }>,
  ): Promise<T>;
}

/** Por dónde pasa y en qué orden: si no cambia, las horas tampoco. */
const pathOf = (route: RouteRecord) =>
  JSON.stringify(
    inOrder(route.direction, route.stops, route.destinations).map(({ id, lat, lng }) => [`${id}`, lat, lng]),
  );

export function createRouteStops(deps: {
  routes: RouteRepository;
  transactions: Transactions;
  distances: RouteDistances;
  clock: Clock;
}): RouteStops {
  const { routes, transactions, distances, clock } = deps;

  async function arrangeOne(scope: CompanyScope, routeId: bigint, tx: Tx): Promise<boolean> {
    await routes.lock(scope, routeId, tx);
    const route = (await routes.findById(scope, routeId, tx))!;
    const assigned = route.assignments.map((assignment) => assignment.passenger.id);
    const travelers = await routes.travelers(scope, assigned, tx);
    const missing = travelers.flatMap((traveler) =>
      addressesOn(route, traveler).map((address) => ({ passengerId: traveler.id, address })),
    );

    let stops = route.stops.map(({ id, lat, lng }) => ({ id, lat, lng }));
    const emptied: bigint[] = [];
    for (const stop of route.stops) {
      let left = stop.passengers.length;
      for (const { id: passengerId, addressId } of stop.passengers) {
        const index = missing.findIndex((one) => one.passengerId === passengerId && one.address.id === addressId);
        const address = missing[index]?.address;
        // En una parada fija sigue aunque quede lejos de su casa (R-16).
        if (address && (stop.manual || sameStop(stop, address))) {
          missing.splice(index, 1);
          continue;
        }
        await routes.unlinkPassenger(scope, stop.id, { passengerId, addressId }, tx);
        left--;
      }
      if (left === 0 && stop.passengers.length > 0) emptied.push(stop.id);
    }

    const ends = endsOf(route.direction, route.destinations);
    const stopFor = async ({ shortName: name, addressLine, lat, lng }: HomeAddress) => {
      const near = stops.find((stop) => sameStop(stop, { lat, lng }));
      if (near) return near.id;
      const data = { name, addressLine, lat, lng, manual: false };
      const id = await routes.createStop(scope, routeId, data, clock(), tx);
      stops = insertStop(stops, { id, lat, lng }, ends);
      return id;
    };
    const filled = new Set<bigint>();
    for (const { passengerId, address } of missing) {
      const stopId = await stopFor(address);
      await routes.linkPassenger(scope, stopId, { passengerId, addressId: address.id }, tx);
      filled.add(stopId);
    }

    // Una parada que queda sin pasajeros se va del recorrido (R-02, RN-32).
    for (const id of emptied.filter((one) => !filled.has(one))) {
      await routes.removeStop(scope, id, tx);
      stops = stops.filter((stop) => stop.id !== id);
    }
    const order = stops.map((stop) => stop.id);
    if (order.join() === route.stops.map((stop) => stop.id).join()) return false;
    await routes.setStopOrder(scope, routeId, order, tx);
    return true;
  }

  /** La hora de cada parada y destino, por las calles y en el orden del recorrido (R-06). */
  async function updateTimes(scope: CompanyScope, routeId: bigint) {
    const route = await routes.findById(scope, routeId);
    if (!route) return;
    const points = inOrder(route.direction, route.stops, route.destinations);
    const along = minutesAlong(await distances.legs(points));
    const minutes = new Map<object, number>(points.map((point, index) => [point, along[index]!]));
    const of = (places: { id: bigint }[]) => new Map(places.map((place) => [place.id, minutes.get(place)!]));
    await transactions.run(async (tx) => {
      await routes.lock(scope, routeId, tx);
      // Si alguien lo cambió mientras contestaba el mapa, las horas las pone ese cambio.
      const now = await routes.findById(scope, routeId, tx);
      if (!now || pathOf(now) !== pathOf(route)) return;
      await routes.setMinutes(scope, routeId, { stops: of(route.stops), destinations: of(route.destinations) }, tx);
    });
  }

  return {
    async arrange(scope, routeIds, tx) {
      const moved: bigint[] = [];
      for (const id of [...routeIds].sort((a, b) => Number(a - b))) if (await arrangeOne(scope, id, tx)) moved.push(id);
      return moved;
    },

    async keepingTimes(scope, work) {
      const { result, moved } = await transactions.run(work);
      if (moved) for (const id of moved) await updateTimes(scope, id);
      return result;
    },
  };
}
