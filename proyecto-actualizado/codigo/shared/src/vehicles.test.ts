import { describe, expect, it } from 'vitest';
import {
  createVehicleRequestSchema,
  licensePlateSchema,
  listVehiclesQuerySchema,
  seatsSchema,
  updateVehicleRequestSchema,
} from './vehicles';
import {
  createDestinationRequestSchema,
  listDestinationsQuerySchema,
  searchPlacesQuerySchema,
  updateDestinationRequestSchema,
} from './destinations';

const messagesOf = (
  schema: {
    safeParse(input: unknown): { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } };
  },
  input: unknown,
) => {
  const result = schema.safeParse(input);
  if (result.success) return 'accepted';
  return Object.fromEntries(result.error!.issues.map((issue) => [issue.path.join('.') || '(body)', issue.message]));
};

describe('vehículos (E-03)', () => {
  it('[E-03] keeps the plate in capitals, with one space between parts', () => {
    expect(licensePlateSchema.parse('  saa   1234 ')).toBe('SAA 1234');
    expect(licensePlateSchema.parse('ab-12\t3')).toBe('AB-12 3');
    expect(licensePlateSchema.parse('ABC')).toBe('ABC');
    expect(licensePlateSchema.parse('A'.repeat(20))).toBe('A'.repeat(20));
  });

  it('[E-03] [UX-09] a wrong plate says what to fix', () => {
    const wrong = 'Revisá la matrícula: letras y números, de 3 a 20.';
    for (const plate of ['AB', 'A'.repeat(21), '-AB', 'AB-', ' AB ', 'AB.1', 'ÑAB', '']) {
      expect(messagesOf(licensePlateSchema, plate), plate).toEqual({ '(body)': wrong });
    }
    expect(messagesOf(licensePlateSchema, 12)).toEqual({ '(body)': 'Escribí la matrícula.' });
  });

  it('[E-03] seats go from 1 to 99, whole', () => {
    const wrong = { '(body)': 'Revisá la cantidad de lugares: de 1 a 99.' };
    expect(seatsSchema.parse(1)).toBe(1);
    expect(seatsSchema.parse(99)).toBe(99);
    expect(messagesOf(seatsSchema, 0)).toEqual(wrong);
    expect(messagesOf(seatsSchema, 100)).toEqual(wrong);
    expect(messagesOf(seatsSchema, 2.5)).toEqual(wrong);
    expect(messagesOf(seatsSchema, '3')).toEqual({ '(body)': 'Escribí la cantidad de lugares.' });
  });

  it('[E-03] creates with or without a regular driver', () => {
    expect(createVehicleRequestSchema.parse({ licensePlate: 'abc 1', seats: 3 })).toEqual({
      licensePlate: 'ABC 1',
      seats: 3,
    });
    expect(createVehicleRequestSchema.parse({ licensePlate: 'abc', seats: 3, regularDriverId: null })).toEqual({
      licensePlate: 'ABC',
      seats: 3,
      regularDriverId: null,
    });
    expect(messagesOf(createVehicleRequestSchema, { licensePlate: 'abc', seats: 3, regularDriverId: '0' })).toEqual({
      regularDriverId: 'El id no es válido.',
    });
  });

  it('[E-03] a change brings at least one field; null takes the driver out', () => {
    expect(updateVehicleRequestSchema.parse({ regularDriverId: null })).toEqual({ regularDriverId: null });
    expect(updateVehicleRequestSchema.parse({ seats: 4 })).toEqual({ seats: 4 });
    expect(updateVehicleRequestSchema.parse({ licensePlate: 'xyz' })).toEqual({ licensePlate: 'XYZ' });
    expect(messagesOf(updateVehicleRequestSchema, {})).toEqual({
      '(body)': 'Mandá la matrícula, los lugares o el conductor habitual para cambiar.',
    });
    expect(messagesOf(updateVehicleRequestSchema, { seats: undefined })).toEqual({
      '(body)': 'Mandá la matrícula, los lugares o el conductor habitual para cambiar.',
    });
  });

  it('[E-03] the list filters by active, as text', () => {
    expect(listVehiclesQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(listVehiclesQuerySchema.parse({ active: 'true' }).active).toBe(true);
    expect(listVehiclesQuerySchema.parse({ active: 'false' }).active).toBe(false);
    expect(messagesOf(listVehiclesQuerySchema, { active: 'yes' })).toEqual({
      active: 'Elegí activos (true) o inactivos (false).',
    });
  });
});

describe('destinos y lugares (R-14, D-17)', () => {
  const school = { name: ' Colegio ', addressLine: ' Calle 1 ', lat: -34.9, lng: -56.1 };

  it('[R-14] a destination has a name, an address and a point on the map', () => {
    expect(createDestinationRequestSchema.parse(school)).toEqual({
      name: 'Colegio',
      addressLine: 'Calle 1',
      lat: -34.9,
      lng: -56.1,
    });
    expect(messagesOf(createDestinationRequestSchema, {})).toEqual({
      name: 'Escribí el nombre del destino.',
      addressLine: 'Escribí la dirección.',
      lat: 'Elegí el lugar en el mapa.',
      lng: 'Elegí el lugar en el mapa.',
    });
    expect(messagesOf(createDestinationRequestSchema, { ...school, name: '  ', addressLine: '' })).toEqual({
      name: 'Escribí el nombre del destino.',
      addressLine: 'Escribí la dirección.',
    });
    expect(messagesOf(createDestinationRequestSchema, { ...school, lat: 91, lng: -181 })).toEqual({
      lat: 'Elegí el lugar en el mapa.',
      lng: 'Elegí el lugar en el mapa.',
    });
    expect(messagesOf(createDestinationRequestSchema, { ...school, lat: -91, lng: 181 })).toEqual({
      lat: 'Elegí el lugar en el mapa.',
      lng: 'Elegí el lugar en el mapa.',
    });
    expect(createDestinationRequestSchema.parse({ ...school, lat: 90, lng: 180 })).toMatchObject({ lat: 90, lng: 180 });
    expect(createDestinationRequestSchema.parse({ ...school, lat: -90, lng: -180 })).toMatchObject({
      lat: -90,
      lng: -180,
    });
  });

  it('[R-14] [UX-09] the name and the address have a limit', () => {
    expect(messagesOf(createDestinationRequestSchema, { ...school, name: 'x'.repeat(121) })).toEqual({
      name: 'El nombre puede tener hasta 120 letras.',
    });
    expect(messagesOf(createDestinationRequestSchema, { ...school, addressLine: 'x'.repeat(256) })).toEqual({
      addressLine: 'La dirección puede tener hasta 255 letras.',
    });
    expect(
      createDestinationRequestSchema.parse({ ...school, name: 'x'.repeat(120), addressLine: 'y'.repeat(255) }),
    ).toMatchObject({
      name: 'x'.repeat(120),
    });
  });

  it('[R-14] a change without the whole location is a field error, and an empty change is a body error', () => {
    const partial = updateDestinationRequestSchema.safeParse({ lat: 1 });
    expect(partial.error?.issues).toEqual([
      {
        code: 'custom',
        path: ['lat'],
        message: 'Para cambiar la ubicación, elegí el lugar en el mapa: dirección y punto juntos.',
      },
    ]);
    expect(updateDestinationRequestSchema.safeParse({}).error?.issues).toEqual([
      { code: 'custom', path: [], message: 'Mandá el nombre o la ubicación para cambiar.' },
    ]);
  });

  it('[R-14] a change brings the name, or the whole location', () => {
    expect(updateDestinationRequestSchema.parse({ name: 'Club' })).toEqual({ name: 'Club' });
    expect(updateDestinationRequestSchema.parse({ addressLine: 'Otra', lat: 1, lng: 2 })).toEqual({
      addressLine: 'Otra',
      lat: 1,
      lng: 2,
    });
    const partial = { lat: 'Para cambiar la ubicación, elegí el lugar en el mapa: dirección y punto juntos.' };
    expect(messagesOf(updateDestinationRequestSchema, { lat: 1 })).toEqual(partial);
    expect(messagesOf(updateDestinationRequestSchema, { name: 'Club', addressLine: 'Otra', lng: 2 })).toEqual(partial);
    expect(messagesOf(updateDestinationRequestSchema, {})).toEqual({
      '(body)': 'Mandá el nombre o la ubicación para cambiar.',
    });
  });

  it('[R-14] the list searches by part of the name', () => {
    expect(listDestinationsQuerySchema.parse({ search: ' cole ', active: 'true' })).toEqual({
      search: 'cole',
      active: true,
      page: 1,
      pageSize: 50,
    });
    expect(messagesOf(listDestinationsQuerySchema, { search: 'x'.repeat(121) })).toEqual({
      search: 'Buscá con hasta 120 letras.',
    });
  });

  it('[D-17] a place search has at least 3 letters, and lat and lng together', () => {
    expect(searchPlacesQuerySchema.parse({ search: ' abc ' })).toEqual({ search: 'abc' });
    expect(searchPlacesQuerySchema.parse({ search: 'club', lat: '-34.9', lng: '-56.1' })).toEqual({
      search: 'club',
      lat: -34.9,
      lng: -56.1,
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: ' ab ' })).toEqual({
      search: 'Escribí al menos 3 letras del nombre o la dirección.',
    });
    expect(messagesOf(searchPlacesQuerySchema, {})).toEqual({ search: 'Escribí el nombre o la dirección del lugar.' });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'x'.repeat(121) })).toEqual({
      search: 'Buscá con hasta 120 letras.',
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'club', lat: '1' })).toEqual({
      lng: 'Mandá lat y lng juntos.',
    });
    expect(messagesOf(searchPlacesQuerySchema, { search: 'club', lng: '1' })).toEqual({
      lng: 'Mandá lat y lng juntos.',
    });
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '90', lng: '180' }).success).toBe(true);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '-90', lng: '-180' }).success).toBe(true);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '90.1', lng: '0' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '-90.1', lng: '0' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '0', lng: '180.1' }).success).toBe(false);
    expect(searchPlacesQuerySchema.safeParse({ search: 'club', lat: '0', lng: '-180.1' }).success).toBe(false);
  });
});
