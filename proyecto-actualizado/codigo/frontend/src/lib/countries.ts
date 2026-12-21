import { countries, countryOf, timeZoneLabel, timeZonesOf } from '@micros/shared';

/** Una misma zona puede tener dos nombres: America/Buenos_Aires y America/Argentina/Buenos_Aires. */
const canonical = (timeZone: string) => new Intl.DateTimeFormat('es', { timeZone }).resolvedOptions().timeZone;

/** Los países para elegir (P-04). Si la empresa tiene uno que no está en la lista, también va, con su código. */
export const countryOptions = (saved: string) =>
  countryOf(saved) ? countries : [{ code: saved, name: saved }, ...countries];

/**
 * Las zonas horarias de un país, por ciudad (D-49). La que ya tiene la empresa (`saved`) está siempre,
 * con el nombre con el que se guardó.
 */
export function timeZoneOptions(country: string, saved?: string) {
  const zones = timeZonesOf(country);
  const all = saved ? [saved, ...zones.filter((timeZone) => canonical(timeZone) !== canonical(saved))] : zones;
  return all
    .map((timeZone) => ({ timeZone, city: timeZoneLabel(timeZone) }))
    .sort((a, b) => a.city.localeCompare(b.city, 'es'));
}

/** La zona que queda al elegir un país: la guardada si vuelve a su país, la única si tiene una, o ninguna. */
export function timeZoneFor(country: string, saved: { country: string; timeZone: string }) {
  if (country === saved.country) return saved.timeZone;
  const zones = timeZonesOf(country);
  return zones.length === 1 ? zones[0]! : '';
}
