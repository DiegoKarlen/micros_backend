import { describe, expect, it } from 'vitest';
import { registerCompanyRequestSchema, updateCompanyRequestSchema } from './companies';
import { countries, countryOf, isTimeZoneOf, timeZoneLabel, timeZonesOf } from './countries';

const company = {
  name: 'Transportes Sur',
  country: 'AR',
  timeZone: 'America/Buenos_Aires',
  contactName: 'Laura Díaz',
  contactPhone: '+54 11 5555 4444',
  contactEmail: 'laura@sur.ar',
};

describe('countries', () => {
  it('[P-04] lists each country once, with its name in Spanish and its time zones, sorted by name', () => {
    const codes = countries.map((country) => country.code);
    expect(new Set(codes).size).toBe(codes.length);
    const names = countries.map((country) => country.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'es')));
    expect(countries.every((country) => /^[A-Z]{2}$/.test(country.code) && country.timeZones.length > 0)).toBe(true);
    expect(countryOf('UY')).toEqual({ code: 'UY', name: 'Uruguay', timeZones: ['America/Montevideo'] });
    expect(countryOf(' br ')?.name).toBe('Brasil');
    expect(countryOf('ES')?.timeZones).toEqual(['Africa/Ceuta', 'Atlantic/Canary', 'Europe/Madrid']);
    // Códigos viejos o que no son países, no.
    for (const code of ['DD', 'YU', 'EU', 'ZZ', 'U', 'URY']) expect(countryOf(code), code).toBeUndefined();
  });

  it('[P-01] gives the time zones of a country, so the web fills it in when there is only one', () => {
    expect(timeZonesOf('uy')).toEqual(['America/Montevideo']);
    expect(timeZonesOf('CL')).toEqual([
      'America/Coyhaique',
      'America/Punta_Arenas',
      'America/Santiago',
      'Pacific/Easter',
    ]);
    expect(timeZonesOf('ZZ')).toEqual([]);
    expect(timeZoneLabel('America/Argentina/Rio_Gallegos')).toBe('Rio Gallegos');
    expect(timeZoneLabel('America/Montevideo')).toBe('Montevideo');
    expect(timeZoneLabel('UTC')).toBe('UTC');
  });

  it('[P-04] a time zone belongs to its country, also by another name of the same zone', () => {
    expect(isTimeZoneOf('UY', 'America/Montevideo')).toBe(true);
    expect(isTimeZoneOf('AR', 'America/Buenos_Aires')).toBe(true);
    expect(isTimeZoneOf('AR', 'America/Argentina/Buenos_Aires')).toBe(true);
    expect(isTimeZoneOf('AR', 'America/Montevideo')).toBe(false);
    expect(isTimeZoneOf('UY', 'America/Argentina/Buenos_Aires')).toBe(false);
    expect(isTimeZoneOf('UY', 'Mars/Olympus')).toBe(false);
    expect(isTimeZoneOf('ZZ', 'America/Montevideo')).toBe(false);
  });

  it('[P-01] [E-01] the company schemas take only countries of the list, and a time zone of that country', () => {
    expect(registerCompanyRequestSchema.parse({ ...company, country: 'ar' })).toEqual(company);
    const issues = (schema: typeof registerCompanyRequestSchema | typeof updateCompanyRequestSchema, body: object) =>
      schema.safeParse(body).error?.issues.map((issue) => [issue.path.join('.'), issue.message]);
    expect(issues(registerCompanyRequestSchema, { ...company, country: 'ZZ' })).toEqual([
      ['country', 'Elegí el país de la lista.'],
    ]);
    expect(issues(registerCompanyRequestSchema, { ...company, timeZone: 'America/Montevideo' })).toEqual([
      ['timeZone', 'Elegí una zona horaria de ese país.'],
    ]);
    expect(issues(updateCompanyRequestSchema, { country: 'UY', timeZone: 'America/Buenos_Aires' })).toEqual([
      ['timeZone', 'Elegí una zona horaria de ese país.'],
    ]);
    // Uno solo no se puede revisar acá: lo revisa la API con lo que la empresa ya tiene.
    expect(updateCompanyRequestSchema.parse({ country: 'AR' })).toEqual({ country: 'AR' });
    expect(updateCompanyRequestSchema.parse({ timeZone: 'America/Buenos_Aires' })).toEqual({
      timeZone: 'America/Buenos_Aires',
    });
  });
});
