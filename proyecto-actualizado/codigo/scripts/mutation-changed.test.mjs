import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectFiles } from './mutation-changed.mjs';

test('keeps services, lib and shared sources, grouped by package', () => {
  const paths = [
    'proyecto-actualizado/codigo/backend/src/services/member.service.ts',
    'proyecto-actualizado/codigo/backend/src/lib/tokens.ts',
    'proyecto-actualizado/codigo/shared/src/members.ts',
    'proyecto-actualizado/codigo/shared/src/nested/dates.ts',
  ];
  assert.deepEqual(selectFiles(paths), {
    backend: ['src/services/member.service.ts', 'src/lib/tokens.ts'],
    shared: ['src/members.ts', 'src/nested/dates.ts'],
  });
});

test('leaves out tests, other layers, other packages and other folders', () => {
  const paths = [
    'proyecto-actualizado/codigo/backend/src/services/member.service.test.ts',
    'proyecto-actualizado/codigo/shared/src/contract.test.ts',
    'proyecto-actualizado/codigo/backend/src/controllers/member.controller.ts',
    'proyecto-actualizado/codigo/backend/src/repositories/member.repository.ts',
    'proyecto-actualizado/codigo/backend/tests/members.test.ts',
    'proyecto-actualizado/codigo/frontend/src/lib/api.ts',
    'proyecto-actualizado/codigo/shared/src/contract.snapshot.json',
    'proyecto-actualizado/documentacion/8.md',
    'src/services/viajes.ts',
  ];
  assert.deepEqual(selectFiles(paths), {});
});
