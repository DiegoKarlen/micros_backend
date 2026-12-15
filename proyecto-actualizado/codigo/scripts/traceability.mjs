// Busca códigos de requerimiento (V-02, RN-08, RNF-19…) en los nombres de los tests
// y genera traceability.md: qué archivos de test cubren cada código.
// Uso: node scripts/traceability.mjs [archivo de salida]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIREMENT_CODE = /\b(?:V|F|N|R|E|C|P|A|H|M|X|UX|RN|RNF|D)-\d{2}\b/g;

const TEST_FILE = /\.test\.(?:ts|tsx|js|jsx|mjs)$/;
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'coverage', '.expo', 'android', 'ios']);
// Nombre de un test: describe('...'), it("..."), test(`...`)
const TEST_NAME = /\b(?:describe|it|test)(?:\.each\([^)]*\))?\s*\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;

function* testFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name) && !entry.name.startsWith('.')) yield* testFiles(join(dir, entry.name));
    } else if (TEST_FILE.test(entry.name)) {
      yield join(dir, entry.name);
    }
  }
}

/** Devuelve un Map código → Set de archivos (rutas relativas a root). */
export function collect(root) {
  const byCode = new Map();
  for (const file of testFiles(root)) {
    const source = readFileSync(file, 'utf8');
    for (const [, , name] of source.matchAll(TEST_NAME)) {
      for (const [code] of name.matchAll(REQUIREMENT_CODE)) {
        if (!byCode.has(code)) byCode.set(code, new Set());
        byCode.get(code).add(relative(root, file).split(sep).join('/'));
      }
    }
  }
  return byCode;
}

export function render(byCode) {
  const lines = ['# Trazabilidad: requerimientos → tests', ''];
  if (byCode.size === 0) {
    lines.push('Todavía no hay tests con códigos de requerimiento en el nombre.');
  } else {
    lines.push('| Código | Archivos de test |', '|---|---|');
    const codes = [...byCode.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    for (const code of codes) lines.push(`| ${code} | ${[...byCode.get(code)].sort().join('<br>')} |`);
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const output = process.argv[2] ?? join(root, 'traceability.md');
  const byCode = collect(root);
  writeFileSync(output, render(byCode));
  process.stdout.write(`traceability: ${byCode.size} requirement code(s) → ${output}\n`);
}
