import { describe, expect, it } from 'vitest';

// Test que falla a propósito para comprobar que ci-v2 bloquea. Este PR no se mergea.
describe('CI blocks a failing test', () => {
  it('fails on purpose', () => {
    expect(1).toBe(2);
  });
});
