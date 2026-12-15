import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { collect, render } from './traceability.mjs';

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'traceability-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

test('maps requirement codes in test names to their files', () => {
  const root = fixture({
    'backend/tests/trip.test.ts':
      "it('[V-02] notifies the family', () => {});\nit('[RN-08] hides other companies', () => {});",
    'app/src/Screen.test.tsx': 'describe("V-02 boarding", () => {});',
  });

  const byCode = collect(root);

  assert.deepEqual([...byCode.get('V-02')].sort(), ['app/src/Screen.test.tsx', 'backend/tests/trip.test.ts']);
  assert.deepEqual([...byCode.get('RN-08')], ['backend/tests/trip.test.ts']);
});

test('ignores codes outside test names, unknown prefixes and node_modules', () => {
  const root = fixture({
    'backend/tests/a.test.ts': "// V-01 in a comment\nit('ZZ-01 and V-1 are not codes', () => {});",
    'node_modules/pkg/b.test.ts': "it('[V-03] vendored', () => {});",
  });

  assert.equal(collect(root).size, 0);
});

test('renders a table sorted by code', () => {
  const markdown = render(
    new Map([
      ['V-10', new Set(['b.test.ts'])],
      ['V-02', new Set(['a.test.ts'])],
    ]),
  );

  assert.ok(markdown.indexOf('| V-02 |') < markdown.indexOf('| V-10 |'));
});
