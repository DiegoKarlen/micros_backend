import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/utils/password';

describe('password hashing', () => {
  it('stores a scrypt hash that verifies the same password', async () => {
    const stored = await hashPassword('Micros2026!');
    expect(stored).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    await expect(verifyPassword('Micros2026!', stored)).resolves.toBe(true);
  });

  it('rejects a different password', async () => {
    const stored = await hashPassword('Micros2026!');
    await expect(verifyPassword('otra', stored)).resolves.toBe(false);
  });

  it('rejects a stored value with another format', async () => {
    await expect(verifyPassword('x', 'bcrypt$abc$def')).resolves.toBe(false);
    await expect(verifyPassword('x', 'scrypt$')).resolves.toBe(false);
  });

  it('uses a different salt each time', async () => {
    expect(await hashPassword('igual')).not.toBe(await hashPassword('igual'));
  });
});
