import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { createAddressRequestSchema, updateAddressRequestSchema } from './families';
import {
  createPassengerRequestSchema,
  documentNumberSchema,
  listPassengersQuerySchema,
  setDocumentRequestSchema,
  setWeeklyPlanRequestSchema,
  updatePassengerRequestSchema,
} from './passengers';

/** Los mensajes de cada campo, como los arma la API. */
const errorsOf = (schema: z.ZodType, value: unknown): Record<string, string> => {
  const result = schema.safeParse(value);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.'), issue.message]));
};

const guardian = { name: 'Eva', mobilePhone: '099 123 456' };
const child = { firstName: 'Tomás', lastName: 'Pérez', destinationId: '1', guardian };
const NAME = 'Escribí el nombre del pasajero.';
const LAST_NAME = 'Escribí el apellido del pasajero.';
const RIDES = 'Elegí si viaja a la ida, a la vuelta o las dos.';
const FAMILY = 'Cargá un responsable o elegí la familia de un hermano.';

describe('alta de pasajero (E-04, E-06)', () => {
  it('[E-04] trims the names and travels both ways by default', () => {
    const parsed = createPassengerRequestSchema.parse({
      ...child,
      firstName: ' Tomás ',
      lastName: ' Pérez ',
      guardian: { ...guardian, name: ' Eva ' },
    });
    expect(parsed).toEqual({ ...child, ridesOutbound: true, ridesReturn: true });
    const oneWay = { ...child, ridesOutbound: false };
    expect(createPassengerRequestSchema.parse(oneWay)).toMatchObject({ ridesOutbound: false, ridesReturn: true });
    expect(errorsOf(createPassengerRequestSchema, { ...child, ridesReturn: false })).toEqual({});
  });

  it('[E-04] explains what is missing or too long', () => {
    expect(errorsOf(createPassengerRequestSchema, { ...child, firstName: ' ', lastName: ' ' })).toEqual({
      firstName: NAME,
      lastName: LAST_NAME,
    });
    const rest = { ...child, firstName: undefined, lastName: undefined };
    expect(errorsOf(createPassengerRequestSchema, rest)).toMatchObject({ firstName: NAME, lastName: LAST_NAME });
    const long = { ...child, firstName: 'a'.repeat(81), lastName: 'b'.repeat(81) };
    expect(errorsOf(createPassengerRequestSchema, long)).toEqual({
      firstName: 'El nombre puede tener hasta 80 letras.',
      lastName: 'El apellido puede tener hasta 80 letras.',
    });
    const edge = { ...child, firstName: 'a'.repeat(80), lastName: 'b'.repeat(80) };
    expect(errorsOf(createPassengerRequestSchema, edge)).toEqual({});
    const named = (name: unknown) =>
      errorsOf(createPassengerRequestSchema, { ...child, guardian: { ...guardian, name } });
    expect(named(' ')).toEqual({ 'guardian.name': 'Escribí el nombre del responsable.' });
    expect(named(undefined)).toEqual({ 'guardian.name': 'Escribí el nombre del responsable.' });
    expect(named('a'.repeat(120))).toEqual({});
    expect(named('a'.repeat(121))).toEqual({ 'guardian.name': 'El nombre puede tener hasta 120 letras.' });
    expect(errorsOf(createPassengerRequestSchema, { ...child, ridesOutbound: false, ridesReturn: false })).toEqual({
      ridesOutbound: RIDES,
    });
  });

  it('[E-06] goes with a new guardian or with the family of a sibling, never both or none', () => {
    const alone = { ...child, guardian: undefined };
    expect(errorsOf(createPassengerRequestSchema, alone)).toEqual({ guardian: FAMILY });
    expect(errorsOf(createPassengerRequestSchema, { ...child, familyId: '3' })).toEqual({ guardian: FAMILY });
    expect(errorsOf(createPassengerRequestSchema, { ...alone, familyId: '3' })).toEqual({});
  });
});

describe('cambios, filtros y documento (E-12, E-15, RN-20)', () => {
  it('[E-15] a change brings at least one field', () => {
    const empty = { '': 'Mandá algún dato del pasajero para cambiar.' };
    expect(errorsOf(updatePassengerRequestSchema, {})).toEqual(empty);
    expect(errorsOf(updatePassengerRequestSchema, { firstName: undefined })).toEqual(empty);
    for (const one of [
      { firstName: 'Ana' },
      { lastName: 'Sosa' },
      { destinationId: '2' },
      { ridesOutbound: false },
      { ridesReturn: false },
    ]) {
      expect(updatePassengerRequestSchema.parse(one)).toEqual(one);
    }
  });

  it('[E-12] lists by status and destination, in pages', () => {
    expect(listPassengersQuerySchema.parse({ status: 'READY', destinationId: '2', page: '3' })).toEqual({
      status: 'READY',
      destinationId: '2',
      page: 3,
      pageSize: 50,
    });
    expect(listPassengersQuerySchema.safeParse({ status: 'OTHER' }).success).toBe(false);
  });

  it('[RN-20] the document is compared without dots, dashes or spaces, in capital letters', () => {
    expect(documentNumberSchema.parse(' 5.123.456-7 ')).toBe('51234567');
    expect(documentNumberSchema.parse('ab 12-c')).toBe('AB12C');
    const message = 'Revisá el documento: letras y números, de 4 a 30.';
    for (const wrong of ['123', '1.2-3', 'A'.repeat(31), '1234/5', '/12345', '']) {
      expect(errorsOf(setDocumentRequestSchema, { documentNumber: wrong })).toEqual({ documentNumber: message });
    }
    expect(errorsOf(setDocumentRequestSchema, { documentNumber: '1234' })).toEqual({});
    expect(errorsOf(setDocumentRequestSchema, { documentNumber: 'A'.repeat(30) })).toEqual({});
    expect(errorsOf(setDocumentRequestSchema, {})).toEqual({ documentNumber: 'Escribí el documento del pasajero.' });
  });
});

describe('plan semanal (R-09, RN-24)', () => {
  const day = { weekday: 1, direction: 'OUTBOUND', addressId: '4' };
  it('[R-09] one address per day and direction, from Monday (1) to Sunday (7)', () => {
    const entries = [day, { ...day, direction: 'RETURN' }, { ...day, weekday: 7, destinationId: '9' }];
    expect(setWeeklyPlanRequestSchema.parse({ entries })).toEqual({ entries });
    expect(errorsOf(setWeeklyPlanRequestSchema, { entries: [day, { ...day, addressId: '5' }] })).toEqual({
      entries: 'Hay un día repetido: va un solo domicilio por día y sentido.',
    });
    expect(errorsOf(setWeeklyPlanRequestSchema, { entries: [] })).toEqual({
      entries: 'Elegí el domicilio de al menos un día.',
    });
    for (const weekday of [0, 8, 1.5, undefined]) {
      expect(errorsOf(setWeeklyPlanRequestSchema, { entries: [{ ...day, weekday }] })).toEqual({
        'entries.0.weekday': 'Elegí el día.',
      });
    }
    expect(errorsOf(setWeeklyPlanRequestSchema, { entries: [{ ...day, direction: 'UP' }] })).toEqual({
      'entries.0.direction': 'Elegí ida o vuelta.',
    });
  });
});

describe('domicilios (E-05, F-16)', () => {
  const place = { addressLine: 'Rivera 2100', lat: -34.9, lng: -56.16 };
  const SHORT_NAME = 'Ponele un nombre corto al domicilio, por ejemplo «Casa de mamá».';
  const PLACE = 'Elegí el lugar en el mapa.';

  it('[E-05] an address has a short name and a place on the map', () => {
    const parsed = createAddressRequestSchema.parse({ ...place, shortName: ' Casa ', addressLine: ' Rivera 2100 ' });
    expect(parsed).toEqual({ shortName: 'Casa', ...place });
    expect(errorsOf(createAddressRequestSchema, {})).toEqual({
      shortName: SHORT_NAME,
      addressLine: 'Escribí la dirección.',
      lat: PLACE,
      lng: PLACE,
    });
    expect(errorsOf(createAddressRequestSchema, { ...place, shortName: ' ', addressLine: ' ' })).toEqual({
      shortName: SHORT_NAME,
      addressLine: 'Escribí la dirección.',
    });
    const long = { ...place, shortName: 'a'.repeat(41), addressLine: 'b'.repeat(256) };
    expect(errorsOf(createAddressRequestSchema, long)).toEqual({
      shortName: 'El nombre corto puede tener hasta 40 letras.',
      addressLine: 'La dirección puede tener hasta 255 letras.',
    });
    const edge = { shortName: 'a'.repeat(40), addressLine: 'b'.repeat(255), lat: 90, lng: 180 };
    expect(errorsOf(createAddressRequestSchema, edge)).toEqual({});
    expect(errorsOf(createAddressRequestSchema, { ...edge, lat: -90, lng: -180 })).toEqual({});
    for (const [lat, lng] of [
      [90.1, 180.1],
      [-90.1, -180.1],
    ]) {
      expect(errorsOf(createAddressRequestSchema, { ...edge, lat, lng })).toEqual({ lat: PLACE, lng: PLACE });
    }
  });

  it('[E-14] a change brings the short name or the whole place', () => {
    expect(updateAddressRequestSchema.parse({ shortName: 'Casa' })).toEqual({ shortName: 'Casa' });
    expect(updateAddressRequestSchema.parse({ location: place })).toEqual({ location: place });
    expect(errorsOf(updateAddressRequestSchema, {})).toEqual({
      '': 'Mandá el nombre corto o la ubicación para cambiar.',
    });
    expect(errorsOf(updateAddressRequestSchema, { location: { addressLine: 'Rivera' } })).toEqual({
      'location.lat': PLACE,
      'location.lng': PLACE,
    });
  });
});
