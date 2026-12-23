#!/usr/bin/env node
// Regenera el Word de un documento desde su .md: el .md manda y el Word se regenera en un PR aparte.
// Usa pandoc en Docker (pandoc/core), así no hay que instalar nada más que Docker. El Word actual
// sirve de plantilla de estilos (--reference-doc), para que el nuevo se vea igual.
//
//   node scripts/word-from-markdown.mjs "8 · Diseño de la API"
//
// Sin nombre, regenera el doc 8, el único en el que manda el .md (el 7 sigue editando los dos).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PANDOC_IMAGE = 'pandoc/core:3.14.0';
export const DEFAULT_DOCUMENTS = ['8 · Diseño de la API'];
export const DOCS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../documentacion');

/** Los argumentos de docker para convertir un documento, con la carpeta montada en /data. */
export function dockerArgs(dir, name, { hasWord }) {
  return [
    'run',
    '--rm',
    '-v',
    `${dir}:/data`,
    PANDOC_IMAGE,
    `${name}.md`,
    '--from',
    'gfm',
    '--to',
    'docx',
    ...(hasWord ? ['--reference-doc', `${name}.docx`] : []),
    '--output',
    `${name}.docx`,
  ];
}

export function run(names, dir = DOCS_DIR, spawn = spawnSync) {
  const list = names.length > 0 ? names : DEFAULT_DOCUMENTS;
  for (const name of list) {
    if (!existsSync(join(dir, `${name}.md`))) throw new Error(`No existe ${name}.md en ${dir}`);
    const result = spawn('docker', dockerArgs(dir, name, { hasWord: existsSync(join(dir, `${name}.docx`)) }), {
      stdio: 'inherit',
    });
    if (result.status !== 0) throw new Error(`pandoc falló con ${name}.md`);
    process.stdout.write(`Listo: ${name}.docx\n`);
  }
  return list;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
