// Mutation testing solo de los archivos que cambia el PR (el CI lo corre en cada PR).
//
//   node scripts/mutation-changed.mjs origin/main
//
// Toma los archivos de backend/src/services, backend/src/lib y shared/src que cambiaron contra esa
// rama y corre Stryker sobre ellos en su paquete. Falla si el mutation score queda por debajo del
// 80 % (thresholds.break en cada stryker.config.mjs). La corrida completa es semanal
// (.github/workflows/mutation-weekly.yml).
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PREFIX = 'proyecto-actualizado/codigo/';

/** Qué mutar en cada paquete, con la misma regla que el `mutate` de su stryker.config.mjs. */
export const TARGETS = {
  backend: /^src\/(services|lib)\/.+(?<!\.test)\.ts$/,
  shared: /^src\/.+(?<!\.test)\.ts$/,
};

/** Los archivos a mutar por paquete, a partir de los paths que da git (desde la raíz del repo). */
export function selectFiles(paths) {
  const selected = {};
  for (const path of paths) {
    if (!path.startsWith(PREFIX)) continue;
    const [pkg, ...rest] = path.slice(PREFIX.length).split('/');
    const file = rest.join('/');
    if (TARGETS[pkg]?.test(file)) (selected[pkg] ??= []).push(file);
  }
  return selected;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2] ?? 'origin/main';
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  // Solo agregados, modificados y renombrados: un archivo borrado no se puede mutar.
  const diff = execFileSync('git', ['diff', '--name-only', '--diff-filter=AMR', `${base}...HEAD`], {
    cwd: root,
    encoding: 'utf8',
  });
  const selected = selectFiles(diff.split('\n').filter(Boolean));
  if (Object.keys(selected).length === 0) {
    process.stdout.write('El PR no cambia services, lib ni shared: no hay nada que mutar.\n');
  }
  for (const [pkg, files] of Object.entries(selected)) {
    process.stdout.write(`${pkg}: ${files.join(', ')}\n`);
    execFileSync('pnpm', ['exec', 'stryker', 'run', '--mutate', files.join(',')], {
      cwd: join(root, pkg),
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
  }
}
