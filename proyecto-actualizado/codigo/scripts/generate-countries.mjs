// Genera shared/src/countries.json: los países (ISO 3166-1 alfa-2) con su nombre en español
// y sus zonas horarias, a partir de los datos de Intl de Node (ICU/CLDR).
// Se corre a mano cuando haga falta actualizar la lista: node scripts/generate-countries.mjs && pnpm format
import { writeFileSync } from 'node:fs';

const names = new Intl.DisplayNames('es', { type: 'region', fallback: 'none' });
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const countries = [];
for (const a of letters) {
  for (const b of letters) {
    const code = a + b;
    const name = names.of(code);
    if (!name || name === code) continue;
    // Códigos viejos (DD, YU…) que Intl lleva a otro país.
    if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
    const timeZones = new Intl.Locale(`und-${code}`).getTimeZones?.() ?? [];
    if (timeZones.length === 0) continue;
    countries.push({ code, name, timeZones });
  }
}
countries.sort((x, y) => x.name.localeCompare(y.name, 'es'));

writeFileSync(new URL('../shared/src/countries.json', import.meta.url), `${JSON.stringify(countries, null, 2)}\n`);
process.stdout.write(`${countries.length} países\n`);
