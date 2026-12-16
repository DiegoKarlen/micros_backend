import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compare, readCoverage, run } from './coverage-ratchet.mjs';

function fixture({ backend, shared, baseline, main }) {
  const root = mkdtempSync(join(tmpdir(), 'ratchet-'));
  for (const [name, pct] of Object.entries({ backend, shared })) {
    mkdirSync(join(root, name, 'coverage'), { recursive: true });
    const total = { lines: { pct: pct[0] }, branches: { pct: pct[1] }, statements: { pct: 0 } };
    writeFileSync(join(root, name, 'coverage', 'coverage-summary.json'), JSON.stringify({ total }));
  }
  if (baseline) writeFileSync(join(root, 'coverage-baseline.json'), JSON.stringify(baseline));
  if (main !== undefined) writeFileSync(join(root, 'main.json'), main);
  return root;
}

const floor = (backend, shared) => ({
  backend: { lines: backend[0], branches: backend[1] },
  shared: { lines: shared[0], branches: shared[1] },
});

test('reads lines and branches of each package, truncated to one decimal', () => {
  const root = fixture({ backend: [98.856, 92.781], shared: [100, 95.5] });
  assert.deepEqual(readCoverage(root), floor([98.8, 92.7], [100, 95.5]));
});

test('fails when a summary is missing', () => {
  const root = mkdtempSync(join(tmpdir(), 'ratchet-'));
  assert.throws(() => readCoverage(root), /Falta .*coverage-summary\.json/);
});

test('passes with the same coverage or more, fails when one metric drops', () => {
  const baseline = floor([98.85, 92.78], [100, 95.5]);
  assert.deepEqual(compare(floor([98.85, 92.78], [100, 95.5]), baseline, 'piso'), []);
  assert.deepEqual(compare(floor([99, 93], [100, 96]), baseline, 'piso'), []);
  assert.deepEqual(compare(floor([98.84, 92.78], [100, 95.5]), baseline, 'piso'), [
    'backend lines: 98.84 % < 98.85 % (piso)',
  ]);
  assert.deepEqual(compare({ backend: baseline.backend }, baseline, 'piso'), [
    'shared lines: no se midió (piso pide 100 %)',
    'shared branches: no se midió (piso pide 95.5 %)',
  ]);
});

test('--update writes the current coverage as the new floor', () => {
  const root = fixture({ backend: [98.85, 92.78], shared: [100, 95.5] });
  assert.deepEqual(run(['--update'], root).failures, []);
  assert.deepEqual(
    JSON.parse(readFileSync(join(root, 'coverage-baseline.json'), 'utf8')),
    floor([98.8, 92.7], [100, 95.5]),
  );
});

test('the floor of the PR cannot be lower than the one in main', () => {
  const main = JSON.stringify(floor([98, 92], [100, 95]));
  // El PR bajó su piso y su cobertura: falla contra main aunque cumpla su propio piso.
  const root = fixture({ backend: [97, 92], shared: [100, 95], baseline: floor([97, 92], [100, 95]), main });
  assert.deepEqual(run(['--main', join(root, 'main.json')], root).failures, [
    'backend lines: 97 % < 98 % (main)',
    'coverage-baseline.json: backend lines: 97 % < 98 % (el piso de main)',
  ]);
});

test('without a floor in main (the PR that adds it) only its own floor counts', () => {
  const root = fixture({ backend: [98, 92], shared: [100, 95], baseline: floor([98, 92], [100, 95]), main: '' });
  assert.deepEqual(run(['--main', join(root, 'main.json')], root).failures, []);
  assert.deepEqual(run(['--main', join(root, 'missing.json')], root).failures, []);
  assert.deepEqual(
    run([], fixture({ backend: [90, 90], shared: [100, 95], baseline: floor([98, 92], [100, 95]) })).failures,
    ['backend lines: 90 % < 98 % (coverage-baseline.json)', 'backend branches: 90 % < 92 % (coverage-baseline.json)'],
  );
});
