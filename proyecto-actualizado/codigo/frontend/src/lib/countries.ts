const regions = new Intl.DisplayNames('es', { type: 'region' });

/** «Uruguay», del código de dos letras. */
export const countryName = (country: string) => regions.of(country) ?? country;

/** «Buenos Aires», de America/Argentina/Buenos_Aires. */
const cityOf = (timeZone: string) => timeZone.split('/').at(-1)!.replaceAll('_', ' ');

/** Una misma zona puede tener dos nombres: America/Buenos_Aires y America/Argentina/Buenos_Aires. */
const canonical = (timeZone: string) => new Intl.DateTimeFormat('es', { timeZone }).resolvedOptions().timeZone;

/**
 * Las zonas horarias de un país, por ciudad. La que ya tiene la empresa está siempre, con el nombre
 * con el que se guardó. Si el navegador no sabe cuáles son las del país, van todas.
 */
export function timeZonesOf(country: string, current: string) {
  const ofCountry = new Intl.Locale(`und-${country}`).getTimeZones?.() ?? Intl.supportedValuesOf('timeZone');
  const others = ofCountry.filter((timeZone) => canonical(timeZone) !== canonical(current));
  return [current, ...others]
    .map((timeZone) => ({ timeZone, city: cityOf(timeZone) }))
    .sort((a, b) => a.city.localeCompare(b.city, 'es'));
}
