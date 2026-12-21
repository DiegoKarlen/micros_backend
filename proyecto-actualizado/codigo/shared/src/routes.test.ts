import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  assignPassengersRequestSchema,
  createRouteRequestSchema,
  createStopRequestSchema,
  listRoutesQuerySchema,
  routeDayQuerySchema,
  setRouteDestinationsRequestSchema,
  setStopOrderRequestSchema,
  updateAssignmentRequestSchema,
  updateRouteRequestSchema,
  updateStopRequestSchema,
} from './routes';

/** Los errores por campo, como los arma la API. */
const errorsOf = (schema: z.ZodType, value: unknown) =>
  Object.fromEntries(schema.safeParse(value).error?.issues.map((one) => [one.path.join('.'), one.message]) ?? []);

const NAME = 'Escribí el nombre del recorrido.';
const TIME = 'Escribí la hora así: 07:30.';

describe('recorridos (R-04 a R-08, R-12)', () => {
  it('[R-04] [R-05] a draft is round trip and outbound by default', () => {
    expect(createRouteRequestSchema.parse({})).toEqual({
      name: 'Recorrido nuevo',
      roundTrip: true,
      direction: 'OUTBOUND',
    });
    expect(createRouteRequestSchema.parse({ name: ' A ', roundTrip: false, direction: 'RETURN' })).toEqual({
      name: 'A',
      roundTrip: false,
      direction: 'RETURN',
    });
    expect(errorsOf(createRouteRequestSchema, { name: 5, direction: 'UP' })).toEqual({
      name: NAME,
      direction: 'Elegí ida o vuelta.',
    });
    expect(createRouteRequestSchema.safeParse({ name: ' ' }).success).toBe(false);
    expect(errorsOf(createRouteRequestSchema, { name: 'a'.repeat(100) })).toEqual({});
    expect(errorsOf(createRouteRequestSchema, { name: 'a'.repeat(101) })).toEqual({
      name: 'El nombre puede tener hasta 100 letras.',
    });
  });

  it('[R-06] [R-07] a change brings some field, with days from 1 to 7 and times as HH:MM', () => {
    expect(updateRouteRequestSchema.parse({ weekdays: [7, 1, 7], vehicleId: null })).toEqual({
      weekdays: [1, 7],
      vehicleId: null,
    });
    for (const departureTime of ['00:00', '09:59', '19:00', '23:59']) {
      expect(errorsOf(updateRouteRequestSchema, { departureTime })).toEqual({});
    }
    for (const departureTime of ['24:00', '7:30', '07:60', '07:30:00', 'a07:30']) {
      expect(errorsOf(updateRouteRequestSchema, { departureTime })).toEqual({ departureTime: TIME });
    }
    expect(errorsOf(updateRouteRequestSchema, { departureTime: 7, weekdays: 3 })).toEqual({
      departureTime: 'Elegí la hora.',
      weekdays: 'Elegí al menos un día.',
    });
    expect(errorsOf(updateRouteRequestSchema, { weekdays: [] })).toEqual({ weekdays: 'Elegí al menos un día.' });
    for (const day of [0, 8, 1.5]) {
      expect(updateRouteRequestSchema.safeParse({ weekdays: [day] }).success, `${day}`).toBe(false);
    }
    for (const [wizardStep, valid] of [
      [0, false],
      [1, true],
      [5, true],
      [6, false],
    ]) {
      expect(updateRouteRequestSchema.safeParse({ wizardStep }).success).toBe(valid);
    }
    expect(errorsOf(updateRouteRequestSchema, {})).toEqual({ '': 'Mandá algún dato del recorrido para cambiar.' });
  });

  it('[R-17] filters by status, destination, driver and day', () => {
    expect(listRoutesQuerySchema.parse({ weekday: '7', status: 'DRAFT' })).toMatchObject({
      weekday: 7,
      status: 'DRAFT',
      page: 1,
    });
    for (const weekday of ['0', '8', '1.5']) expect(listRoutesQuerySchema.safeParse({ weekday }).success).toBe(false);
    expect(listRoutesQuerySchema.safeParse({ weekday: '1' }).success).toBe(true);
  });

  it('[R-12] has between 1 and 10 different destinations', () => {
    const list = (count: number) => ({
      destinations: Array.from({ length: count }, (_, index) => ({ destinationId: `${index + 1}` })),
    });
    expect(setRouteDestinationsRequestSchema.parse(list(1))).toEqual({
      destinations: [{ destinationId: '1', entryTime: null, departureTime: null }],
    });
    expect(errorsOf(setRouteDestinationsRequestSchema, list(0))).toEqual({
      destinations: 'Elegí al menos un destino.',
    });
    expect(errorsOf(setRouteDestinationsRequestSchema, list(10))).toEqual({});
    expect(errorsOf(setRouteDestinationsRequestSchema, list(11))).toEqual({
      destinations: 'Un recorrido puede tener hasta 10 destinos.',
    });
    const twice = { destinations: [{ destinationId: '1' }, { destinationId: '1' }] };
    expect(errorsOf(setRouteDestinationsRequestSchema, twice)).toEqual({ destinations: 'Hay un destino repetido.' });
  });

  it('[R-08] assigns up to 99 passengers, with dates in order', () => {
    expect(assignPassengersRequestSchema.parse({ passengerIds: ['1', '1', '2'] })).toEqual({
      passengerIds: ['1', '2'],
      startDate: null,
      endDate: null,
    });
    expect(errorsOf(assignPassengersRequestSchema, { passengerIds: [] })).toEqual({
      passengerIds: 'Elegí al menos un pasajero.',
    });
    const ids = (count: number) => ({ passengerIds: Array.from({ length: count }, (_, index) => `${index + 1}`) });
    expect(errorsOf(assignPassengersRequestSchema, ids(99))).toEqual({});
    expect(errorsOf(assignPassengersRequestSchema, ids(100))).toEqual({
      passengerIds: 'Elegí hasta 99 pasajeros por vez.',
    });
    const dates = (startDate: string | null, endDate: string | null) =>
      errorsOf(assignPassengersRequestSchema, { passengerIds: ['1'], startDate, endDate });
    expect(dates('2026-12-16', '2026-12-16')).toEqual({});
    expect(dates('2026-12-17', null)).toEqual({});
    expect(dates(null, '2026-12-17')).toEqual({});
    expect(dates('2026-12-17', '2026-12-16')).toEqual({
      endDate: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.',
    });
    expect(dates('ayer', null)).toEqual({ startDate: 'Elegí una fecha.' });
    expect(errorsOf(updateAssignmentRequestSchema, {})).toEqual({ '': 'Mandá la fecha desde o la fecha hasta.' });
    expect(updateAssignmentRequestSchema.parse({ endDate: null })).toEqual({ endDate: null });
    expect(errorsOf(routeDayQuerySchema, { date: '16/12' })).toEqual({ date: 'Elegí una fecha.' });
  });
});

describe('paradas (R-01, R-06, R-16)', () => {
  const place = { addressLine: 'Rivera 2100', lat: -34.9, lng: -56.16 };
  const PLACE = 'Elegí el lugar en el mapa.';

  it('[R-01] the order brings at least one stop', () => {
    expect(errorsOf(setStopOrderRequestSchema, { stopIds: [] })).toEqual({
      stopIds: 'Mandá las paradas en el orden nuevo.',
    });
    expect(errorsOf(setStopOrderRequestSchema, { stopIds: ['1'] })).toEqual({});
  });

  it('[R-16] a stop has a name and a place on the map', () => {
    expect(createStopRequestSchema.parse({ name: ' Plaza ', ...place, addressLine: ' Rivera 2100 ' })).toEqual({
      name: 'Plaza',
      ...place,
      passengerIds: [],
    });
    expect(errorsOf(createStopRequestSchema, {})).toEqual({
      name: 'Escribí el nombre de la parada.',
      addressLine: 'Escribí la dirección.',
      lat: PLACE,
      lng: PLACE,
    });
    expect(createStopRequestSchema.safeParse({ ...place, name: ' ' }).success).toBe(false);
    expect(createStopRequestSchema.safeParse({ ...place, name: 'A', addressLine: ' ' }).success).toBe(false);
    const edge = { name: 'a'.repeat(80), addressLine: 'b'.repeat(255), lat: 90, lng: 180 };
    expect(errorsOf(createStopRequestSchema, edge)).toEqual({});
    expect(errorsOf(createStopRequestSchema, { ...edge, lat: -90, lng: -180 })).toEqual({});
    expect(errorsOf(createStopRequestSchema, { ...edge, name: 'a'.repeat(81), addressLine: 'b'.repeat(256) })).toEqual({
      name: 'El nombre puede tener hasta 80 letras.',
      addressLine: 'La dirección puede tener hasta 255 letras.',
    });
    for (const sign of [1, -1]) {
      const outside = { ...edge, lat: 90.1 * sign, lng: 180.1 * sign };
      expect(Object.keys(errorsOf(createStopRequestSchema, outside))).toEqual(['lat', 'lng']);
    }
  });

  it('[R-06] a change brings the name, the whole place or the time', () => {
    expect(updateStopRequestSchema.parse({ location: place })).toEqual({ location: place });
    expect(errorsOf(updateStopRequestSchema, {})).toEqual({ '': 'Mandá algún dato de la parada para cambiar.' });
    expect(errorsOf(updateStopRequestSchema, { location: { lat: 1 } })).toEqual({
      'location.addressLine': 'Escribí la dirección.',
      'location.lng': PLACE,
    });
    expect(errorsOf(updateStopRequestSchema, { estimatedTime: '7' })).toEqual({ estimatedTime: TIME });
  });
});
