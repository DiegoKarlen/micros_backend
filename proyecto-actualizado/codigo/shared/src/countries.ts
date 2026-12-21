import COUNTRY_DATA from './countries.json';

/** Un país (ISO 3166-1 alfa-2) con su nombre en español y sus zonas horarias (P-04). */
export interface Country {
  code: string;
  name: string;
  timeZones: readonly string[];
}

/**
 * Los países que se pueden elegir, ordenados por nombre (P-01, E-01). Sale de
 * `countries.json` (datos de Intl: Node, ICU y la base de zonas), que genera `scripts/generate-countries.mjs`.
 */
export const countries: readonly Country[] = COUNTRY_DATA;

const byCode = new Map(countries.map((country) => [country.code, country]));

/** El país de ese código (en mayúsculas o minúsculas), o `undefined` si no está en la lista. */
export const countryOf = (code: string): Country | undefined => byCode.get(code.trim().toUpperCase());

/** Las zonas horarias de un país: si hay una sola, la web la completa sola (P-01). */
export const timeZonesOf = (code: string): readonly string[] => countryOf(code)?.timeZones ?? [];

/** El nombre de una zona para mostrar: la ciudad, sin guiones bajos («America/Buenos_Aires» → «Buenos Aires»). */
export const timeZoneLabel = (timeZone: string): string =>
  timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ');

const canonical = (timeZone: string): string | undefined => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

/**
 * Si la zona horaria es de ese país. Acepta también otro nombre de la misma zona
 * (America/Argentina/Buenos_Aires y America/Buenos_Aires son la misma).
 */
export const isTimeZoneOf = (code: string, timeZone: string): boolean => {
  const zones = timeZonesOf(code);
  if (zones.includes(timeZone)) return true;
  const same = canonical(timeZone);
  return same !== undefined && zones.some((zone) => canonical(zone) === same);
};

export const countryMessages = {
  notInList: 'Elegí el país de la lista.',
  timeZoneOfCountry: 'Elegí una zona horaria de ese país.',
};
