// La cobertura no baja: compara la de esta corrida con coverage-baseline.json.
//
//   node scripts/coverage-ratchet.mjs                 compara y falla si algo bajó
//   node scripts/coverage-ratchet.mjs --update        guarda la cobertura actual como piso
//   node scripts/coverage-ratchet.mjs --main <file>   además falla si el piso de este PR es más bajo que el de main
//
// Lee backend/coverage/coverage-summary.json (unitarios + integración, de test:coverage:all) y
// shared/coverage/coverage-summary.json (de test:coverage). Mide líneas y ramas, truncadas a un decimal:
// la misma suite puede dar centésimas distintas en otra máquina.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGES = ['backend', 'shared'];
export const METRICS = ['lines', 'branches'];
const round = (value) => Math.floor(value * 10) / 10;

/** La cobertura de cada paquete según sus coverage-summary.json. */
export function readCoverage(root, packages = PACKAGES) {
  const coverage = {};
  for (const name of packages) {
    const file = join(root, name, 'coverage', 'coverage-summary.json');
    if (!existsSync(file)) throw new Error(`Falta ${file}: corré antes los tests con cobertura.`);
    const { total } = JSON.parse(readFileSync(file, 'utf8'));
    coverage[name] = Object.fromEntries(METRICS.map((metric) => [metric, round(total[metric].pct)]));
  }
  return coverage;
}

/** Cada métrica que quedó por debajo del piso, con un texto para el log. */
export function compare(current, floor, label) {
  const failures = [];
  for (const [name, metrics] of Object.entries(floor)) {
    for (const [metric, minimum] of Object.entries(metrics)) {
      const value = current[name]?.[metric];
      if (value === undefined) failures.push(`${name} ${metric}: no se midió (${label} pide ${minimum} %)`);
      else if (value < minimum) failures.push(`${name} ${metric}: ${value} % < ${minimum} % (${label})`);
    }
  }
  return failures;
}

export function run(argv, root) {
  const baselineFile = join(root, 'coverage-baseline.json');
  const current = readCoverage(root);
  if (argv.includes('--update')) {
    writeFileSync(baselineFile, `${JSON.stringify(current, null, 2)}\n`);
    return { failures: [], current };
  }
  const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'));
  const failures = compare(current, baseline, 'coverage-baseline.json');
  const mainIndex = argv.indexOf('--main');
  if (mainIndex !== -1) {
    const mainFile = argv[mainIndex + 1];
    // En main todavía no hay piso (el PR que lo crea): no hay con qué comparar.
    if (mainFile && existsSync(mainFile) && readFileSync(mainFile, 'utf8').trim() !== '') {
      const main = JSON.parse(readFileSync(mainFile, 'utf8'));
      failures.push(...compare(current, main, 'main'));
      failures.push(...compare(baseline, main, 'el piso de main').map((text) => `coverage-baseline.json: ${text}`));
    }
  }
  return { failures, current };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const { failures, current } = run(process.argv.slice(2), root);
  for (const [name, metrics] of Object.entries(current)) {
    process.stdout.write(`${name}: ${METRICS.map((metric) => `${metric} ${metrics[metric]} %`).join(', ')}\n`);
  }
  if (failures.length > 0) {
    for (const failure of failures) process.stderr.write(`::error::La cobertura bajó: ${failure}\n`);
    process.stderr.write('Sumá tests que cubran lo que falta. Si subió, guardá el piso nuevo con --update.\n');
    process.exit(1);
  }
}
