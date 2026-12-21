import { describe, expect, it } from 'vitest';
import {
  addressesOn,
  bestPosition,
  endsOf,
  inOrder,
  peakOf,
  planDay,
  reversedOrder,
  rideOn,
  sameStop,
  type Traveler,
} from '../src/lib/route-plan';

const p = (lng: number, lat = 0) => ({ lat, lng });
const school = { id: 1n, name: 'Escuela', addressLine: 'E', ...p(10) };
const club = { id: 2n, name: 'Club', addressLine: 'C', ...p(12) };
const home = (id: bigint, lng: number) => ({ id, shortName: `Casa ${id}`, addressLine: `Calle ${id}`, ...p(lng) });

const traveler = (data: Partial<Traveler> = {}): Traveler => ({
  id: 5n,
  firstName: 'Tomás',
  lastName: 'Pérez',
  ridesOutbound: true,
  ridesReturn: true,
  destinationId: 1n,
  addresses: [home(11n, 1), home(12n, 5)],
  plan: [],
  ...data,
});

describe('orden de las paradas (RN-31, R-05)', () => {
  it('[RN-31] two addresses less than 30 m away share a stop', () => {
    expect(sameStop(p(0), p(0, 0.00026))).toBe(true);
    expect(sameStop(p(0), p(0, 0.00028))).toBe(false);
    // 30 m justos ya son dos paradas.
    expect(sameStop(p(0), p(0, 0.00026979648177561917))).toBe(false);
  });

  it('[R-12] the outbound ends at the first destination and the return leaves from the last one', () => {
    const schools = [p(10), p(11), p(12)];
    expect(endsOf('OUTBOUND', schools)).toEqual({ last: p(10) });
    expect(endsOf('RETURN', schools)).toEqual({ first: p(12) });
  });

  it('[RN-31] a new stop goes where it adds the least detour', () => {
    const outbound = { last: p(10) };
    expect(bestPosition([], p(3), outbound)).toBe(0);
    expect(bestPosition([p(1), p(5)], p(0), outbound)).toBe(0);
    expect(bestPosition([p(1), p(5)], p(3), outbound)).toBe(1);
    expect(bestPosition([p(1), p(5)], p(7), outbound)).toBe(2);
    expect(bestPosition([p(8), p(5)], p(7), { first: p(10) })).toBe(1);
    expect(bestPosition([p(8), p(5)], p(2), { first: p(10) })).toBe(2);
    // Sin destinos todavía.
    expect(bestPosition([p(1), p(5)], p(7), {})).toBe(2);
    // Si da igual, el primer lugar.
    expect(bestPosition([p(1), p(1)], p(1), {})).toBe(0);
  });

  it('[R-05] homes come before the destinations in the outbound and after them in the return', () => {
    expect(inOrder('OUTBOUND', ['a', 'b'], [1, 2])).toEqual(['a', 'b', 1, 2]);
    expect(inOrder('RETURN', ['a', 'b'], [1, 2])).toEqual([1, 2, 'a', 'b']);
    expect(endsOf('OUTBOUND', [school, club])).toEqual({ last: school });
    expect(endsOf('RETURN', [club, school])).toEqual({ first: school });
    expect(endsOf('RETURN', [])).toEqual({ first: undefined });
  });

  it('[R-05] the return goes the other way round, and its own stops where they detour least', () => {
    const [a, b, c, own] = [p(1), p(3), p(8), p(5)];
    expect(reversedOrder([a, own, b, c], [a, b, c], { first: p(10) })).toEqual([c, own, b, a]);
    expect(reversedOrder([a, b, c], [b, c, a], {})).toEqual([a, c, b]);
  });
});

describe('cuándo viaja cada pasajero (R-09, R-13, RN-24)', () => {
  const route = { direction: 'OUTBOUND' as const, destinations: [school], weekdays: [1, 2, 3] };

  it('[RN-24] without a plan for a day, the first address and the default destination count', () => {
    const kid = traveler();
    expect(rideOn(route, kid, 1)).toEqual({ address: kid.addresses[0], destinationId: 1n });
    expect(rideOn(route, traveler({ addresses: [] }), 1)).toBeNull();
  });

  it('[R-09] the plan of that day and direction wins', () => {
    const plan = [
      { weekday: 1, direction: 'RETURN' as const, addressId: 12n, destinationId: 2n },
      { weekday: 2, direction: 'OUTBOUND' as const, addressId: 12n, destinationId: 1n },
      { weekday: 3, direction: 'OUTBOUND' as const, addressId: 12n, destinationId: 2n },
    ];
    const kid = traveler({ plan });
    expect(rideOn(route, kid, 1)?.address.id).toBe(11n);
    expect(rideOn(route, kid, 2)?.address.id).toBe(12n);
    // El miércoles va a otro destino: no viaja en este recorrido (R-13).
    expect(rideOn(route, kid, 3)).toBeNull();
    expect(rideOn({ ...route, destinations: [club] }, kid, 3)?.destinationId).toBe(2n);
    expect(addressesOn(route, kid).map((one) => one.id)).toEqual([11n, 12n]);
    expect(addressesOn({ ...route, weekdays: [2, 3] }, kid).map((one) => one.id)).toEqual([12n]);
  });

  it('[E-15] rides only the ways chosen', () => {
    const back = { ...route, direction: 'RETURN' as const };
    const ways = (data: Partial<Traveler>) =>
      [route, back].map((one) => rideOn(one, traveler({ ...data }), 1) !== null);
    expect(ways({ ridesReturn: false })).toEqual([true, false]);
    expect(ways({ ridesOutbound: false })).toEqual([false, true]);
  });
});

describe('un día del recorrido (R-15, R-10)', () => {
  const stop = (id: bigint, lng: number, passengers: { id: bigint; addressId: bigint }[] = []) => ({
    id,
    name: `Parada ${id}`,
    addressLine: `Dirección ${id}`,
    ...p(lng),
    passengers,
  });
  const tomas = traveler();
  const ana = traveler({ id: 6n, firstName: 'Ana', addresses: [home(13n, 5)], destinationId: 2n });

  it('[R-10] in the return they board at the destinations and leave at their homes', () => {
    const route = {
      direction: 'RETURN' as const,
      destinations: [club, school],
      stops: [stop(22n, 5, [{ id: 6n, addressId: 13n }]), stop(21n, 1, [{ id: 5n, addressId: 11n }])],
    };
    const points = planDay(route, [tomas, ana], 1);
    expect(points.map((one) => [one.type, one.id, one.onBoard])).toEqual([
      ['DESTINATION', 2n, 1],
      ['DESTINATION', 1n, 2],
      ['STOP', 22n, 1],
      ['STOP', 21n, 0],
    ]);
    expect(peakOf(points)).toBe(2);
    const absent = planDay(route, [tomas, ana], 1, { absent: new Set([6n]) });
    expect(absent.map((one) => one.onBoard)).toEqual([0, 1, 1, 0]);
    expect(peakOf([])).toBe(0);
  });

  it('[R-16] boards at the stop it was given, also far from home', () => {
    const far = stop(21n, 8, [{ id: 5n, addressId: 11n }]);
    const own = stop(22n, 1, [{ id: 5n, addressId: 12n }]);
    const route = { direction: 'OUTBOUND' as const, destinations: [school], stops: [own, far] };
    expect(planDay(route, [tomas], 1).map((one) => one.id)).toEqual([21n, 1n]);
    // La de otro pasajero con ese domicilio no es la suya: sube en la que está al lado de su casa.
    const brother = traveler({ id: 7n });
    expect(planDay(route, [brother], 1).map((one) => one.id)).toEqual([22n, 1n]);
  });

  it('[RN-27] for an address without a stop adds one only for that day, shared by brothers', () => {
    const route = { direction: 'OUTBOUND' as const, destinations: [school], stops: [stop(21n, 1), stop(22n, 8)] };
    const brother = traveler({ id: 7n, firstName: 'Leo' });
    const addresses = new Map([
      [5n, 12n],
      [7n, 12n],
    ]);
    const points = planDay(route, [tomas, brother], 1, { addresses });
    expect(points[0]).toEqual({
      type: 'STOP',
      id: null,
      name: 'Casa 12',
      addressLine: 'Calle 12',
      ...p(5),
      onBoard: 2,
      passengers: [
        { id: 5n, firstName: 'Tomás', lastName: 'Pérez', absent: false },
        { id: 7n, firstName: 'Leo', lastName: 'Pérez', absent: false },
      ],
    });
    expect(points).toHaveLength(2);
  });
});
