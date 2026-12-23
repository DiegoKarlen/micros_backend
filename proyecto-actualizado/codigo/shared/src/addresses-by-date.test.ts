import { describe, expect, it } from 'vitest';
import { absenceMessages } from './absences';
import { createAddressByDateRequestSchema } from './addresses-by-date';

const issues = (value: unknown) =>
  createAddressByDateRequestSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));

describe('domicilio para una fecha (F-19)', () => {
  it('[F-19] one day without the day until, or a range with the day until the same or later', () => {
    const one = { startDate: '2026-12-16', direction: 'BOTH', addressId: '7' };
    expect(createAddressByDateRequestSchema.parse(one)).toEqual(one);
    for (const endDate of ['2026-12-16', '2026-12-17']) {
      expect(createAddressByDateRequestSchema.safeParse({ ...one, endDate }).success).toBe(true);
    }
    expect(issues({ ...one, endDate: '2026-12-15' })).toEqual([
      { path: ['endDate'], message: absenceMessages.endBeforeStart },
    ]);
  });

  it('[F-19] it needs a real day, a direction and one of the addresses', () => {
    expect(issues({ startDate: '16/12/2026', direction: 'BOTH', addressId: '7' })).toEqual([
      { path: ['startDate'], message: 'Elegí una fecha.' },
    ]);
    expect(issues({ startDate: '2026-12-16', direction: 'BOTH', addressId: 'casa' })).toEqual([
      { path: ['addressId'], message: 'Elegí un domicilio.' },
    ]);
    expect(createAddressByDateRequestSchema.safeParse({ startDate: '2026-12-16', addressId: '7' }).success).toBe(false);
  });
});
