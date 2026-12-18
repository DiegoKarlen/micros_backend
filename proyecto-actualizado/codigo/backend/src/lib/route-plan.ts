import type { RouteDirection } from '@micros/shared';
import { distanceMeters } from './places';
import type { Point } from './route-distances';

/**
 * Cómo se arma un recorrido (R-02, R-10, R-13, R-15, RN-31): qué días viaja cada pasajero, por qué
 * parada pasa, en qué orden y cuántos van en cada tramo. Son cuentas puras: no tocan la base ni el
 * mapa.
 */

/** Dos domicilios a menos de esto comparten parada (RN-31). */
export const SAME_STOP_METERS = 30;

export const sameStop = (a: Point, b: Point) => distanceMeters(a, b) < SAME_STOP_METERS;

/** Entre qué puntos van las casas: en la ida terminan en el primer destino; en la vuelta salen del último. */
export interface Ends {
  first?: Point | undefined;
  last?: Point | undefined;
}

export const endsOf = (direction: RouteDirection, destinations: Point[]): Ends =>
  direction === 'OUTBOUND' ? { last: destinations[0] } : { first: destinations.at(-1) };

/** Las casas y los destinos en el orden en que se pasa: la ida termina en los destinos; la vuelta empieza ahí. */
export const inOrder = <S, D>(direction: RouteDirection, stops: S[], destinations: D[]): (S | D)[] =>
  direction === 'OUTBOUND' ? [...stops, ...destinations] : [...destinations, ...stops];

/** En qué lugar agrega menos desvío, en línea recta (RN-31). Si da igual, el primero. */
export function bestPosition(stops: Point[], point: Point, { first, last }: Ends): number {
  const between = (a: Point | undefined, b: Point | undefined) => (a && b ? distanceMeters(a, b) : 0);
  const path = [first, ...stops, last];
  let best = { position: 0, detour: Infinity };
  for (let position = 0; position <= stops.length; position++) {
    const [before, after] = [path[position], path[position + 1]];
    const detour = between(before, point) + between(point, after) - between(before, after);
    if (detour < best.detour) best = { position, detour };
  }
  return best.position;
}

/** Suma la parada donde menos desvío agrega. */
export function insertStop<S extends Point>(stops: S[], stop: S, ends: Ends): S[] {
  const position = bestPosition(stops, stop, ends);
  return [...stops.slice(0, position), stop, ...stops.slice(position)];
}

/** Las paradas de la vuelta en el orden inverso a la ida (R-05). Las que no están en la ida, donde menos desvían. */
export function reversedOrder<S extends Point>(stops: S[], outbound: Point[], ends: Ends): S[] {
  const place = (stop: S) => outbound.findIndex((other) => sameStop(stop, other));
  const shared = stops.filter((stop) => place(stop) >= 0).sort((a, b) => place(b) - place(a));
  const own = stops.filter((stop) => place(stop) < 0);
  return own.reduce((order, stop) => insertStop(order, stop, ends), shared);
}

/** Un domicilio aceptado de la familia. */
export interface HomeAddress extends Point {
  id: bigint;
  shortName: string;
  addressLine: string;
}

/** Lo que hace falta para saber cuándo viaja un pasajero, de dónde y adónde (R-09, R-13). */
export interface Traveler {
  id: bigint;
  firstName: string;
  lastName: string;
  ridesOutbound: boolean;
  ridesReturn: boolean;
  destinationId: bigint;
  /** Los aceptados, del primero que se cargó al último. */
  addresses: HomeAddress[];
  plan: { weekday: number; direction: RouteDirection; addressId: bigint; destinationId: bigint }[];
}

interface RouteShape {
  direction: RouteDirection;
  destinations: { id: bigint }[];
}

/** De dónde y adónde va ese día en ese recorrido, o null si no viaja en él (RN-24, R-13). */
export function rideOn(
  { direction, destinations }: RouteShape,
  traveler: Traveler,
  weekday: number,
  /** El domicilio elegido solo para esa fecha (RN-27). */
  addressForDate?: bigint,
): { address: HomeAddress; destinationId: bigint } | null {
  if (!(direction === 'OUTBOUND' ? traveler.ridesOutbound : traveler.ridesReturn)) return null;
  const planned = traveler.plan.find((day) => day.weekday === weekday && day.direction === direction);
  const destinationId = planned?.destinationId ?? traveler.destinationId;
  if (!destinations.some((destination) => destination.id === destinationId)) return null;
  const addressId = addressForDate ?? planned?.addressId ?? traveler.addresses[0]?.id;
  const address = traveler.addresses.find((one) => one.id === addressId);
  return address ? { address, destinationId } : null;
}

/** Los domicilios que usa en los días del recorrido, sin repetir: cada uno necesita su parada (R-02). */
export function addressesOn(route: RouteShape & { weekdays: number[] }, traveler: Traveler): HomeAddress[] {
  const used = new Set(route.weekdays.map((weekday) => rideOn(route, traveler, weekday)?.address));
  return traveler.addresses.filter((address) => used.has(address));
}

export interface DayStop extends Point {
  /** Nulo si es una parada solo por ese día. */
  id: bigint | null;
  name: string;
  addressLine: string;
}

/** Una parada del recorrido, con quienes suben o bajan ahí siempre. */
type FixedStop = DayStop & { passengers: { id: bigint; addressId: bigint }[] };

export interface DayDestination extends Point {
  id: bigint;
  name: string;
  addressLine: string;
}

export interface DayPassenger {
  id: bigint;
  firstName: string;
  lastName: string;
  absent: boolean;
}

/** Un lugar por el que pasa ese día, quiénes suben o bajan y cuántos siguen viaje. */
export interface DayPoint extends Point {
  type: 'STOP' | 'DESTINATION';
  id: bigint | null;
  name: string;
  addressLine: string;
  passengers: DayPassenger[];
  onBoard: number;
}

/**
 * El recorrido de un día (R-15): solo las paradas y los destinos de quienes viajan ese día, en el
 * orden del recorrido. Quien tiene una ausencia aparece marcado y no ocupa lugar (RN-41, R-10).
 */
export function planDay(
  route: { direction: RouteDirection; stops: FixedStop[]; destinations: DayDestination[] },
  travelers: Traveler[],
  weekday: number,
  exceptions: { addresses?: Map<bigint, bigint>; absent?: Set<bigint> } = {},
): DayPoint[] {
  const { direction, destinations } = route;
  let stops: DayStop[] = route.stops;
  const atStop = new Map<DayStop, DayPassenger[]>();
  const atDestination = new Map<bigint, DayPassenger[]>();
  for (const traveler of travelers) {
    const { id, firstName, lastName } = traveler;
    const ride = rideOn(route, traveler, weekday, exceptions.addresses?.get(id));
    if (!ride) continue;
    const { address, destinationId } = ride;
    let stop: DayStop | undefined =
      // La suya, que puede ser una parada a mano lejos de la casa (R-16).
      route.stops.find((one) => one.passengers.some((p) => p.id === id && p.addressId === address.id)) ??
      stops.find((one) => sameStop(one, address));
    if (!stop) {
      const { shortName: name, addressLine, lat, lng } = address;
      stop = { id: null, name, addressLine, lat, lng };
      stops = insertStop(stops, stop, endsOf(direction, destinations));
    }
    const passenger = { id, firstName, lastName, absent: exceptions.absent?.has(id) ?? false };
    atStop.set(stop, [...(atStop.get(stop) ?? []), passenger]);
    atDestination.set(destinationId, [...(atDestination.get(destinationId) ?? []), passenger]);
  }
  const point = (type: DayPoint['type'], place: Point & Omit<DayDestination, 'id'>, id: bigint | null) => ({
    type,
    id,
    name: place.name,
    addressLine: place.addressLine,
    lat: place.lat,
    lng: place.lng,
  });
  const homes = stops.flatMap((stop) => {
    const passengers = atStop.get(stop);
    return passengers ? [{ ...point('STOP', stop, stop.id), passengers }] : [];
  });
  const schools = destinations.flatMap((destination) => {
    const passengers = atDestination.get(destination.id);
    return passengers ? [{ ...point('DESTINATION', destination, destination.id), passengers }] : [];
  });
  // En la ida suben en las casas y bajan en los destinos; en la vuelta, al revés (RN-47).
  const boardsAt = direction === 'OUTBOUND' ? 'STOP' : 'DESTINATION';
  let onBoard = 0;
  return inOrder(direction, homes, schools).map((place) => {
    const traveling = place.passengers.filter((passenger) => !passenger.absent).length;
    onBoard += place.type === boardsAt ? traveling : -traveling;
    return { ...place, onBoard };
  });
}

/** Cuántos van en el tramo más lleno. */
export const peakOf = (points: DayPoint[]): number => Math.max(0, ...points.map((point) => point.onBoard));
