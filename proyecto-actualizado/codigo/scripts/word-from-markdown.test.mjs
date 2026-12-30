import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_DOCUMENTS, PANDOC_IMAGE, dockerArgs, run } from './word-from-markdown.mjs';

test('converts with pandoc in Docker, using the current Word as the style template', () => {
  assert.deepEqual(dockerArgs('/docs', '8 · API', { hasWord: true }), [
    'run',
    '--rm',
    '-v',
    '/docs:/data',
    PANDOC_IMAGE,
    '8 · API.md',
    '--from',
    'gfm',
    '--to',
    'docx',
    '--reference-doc',
    '8 · API.docx',
    '--output',
    '8 · API.docx',
  ]);
  assert.equal(dockerArgs('/docs', 'Nuevo', { hasWord: false }).includes('--reference-doc'), false);
});

test('runs one conversion per document and fails when pandoc fails or the .md is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'word-'));
  writeFileSync(join(dir, 'A.md'), '# A');
  writeFileSync(join(dir, 'A.docx'), '');
  writeFileSync(join(dir, 'B.md'), '# B');
  const calls = [];
  const ok = (command, args) => (calls.push([command, args.at(-1), args.includes('--reference-doc')]), { status: 0 });
  assert.deepEqual(run(['A', 'B'], dir, ok), ['A', 'B']);
  assert.deepEqual(calls, [
    ['docker', 'A.docx', true],
    ['docker', 'B.docx', false],
  ]);
  assert.throws(() => run(['A'], dir, () => ({ status: 1 })), /pandoc falló con A\.md/);
  assert.throws(() => run(['C'], dir, ok), /No existe C\.md/);
  // Sin nombre, el doc 8.
  assert.deepEqual(DEFAULT_DOCUMENTS, ['8 · Diseño de la API']);
  assert.throws(() => run([], dir, ok), /No existe 8 · Diseño de la API\.md/);
});
