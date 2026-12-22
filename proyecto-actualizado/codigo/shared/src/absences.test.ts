import { describe, expect, it } from 'vitest';
import { absenceMessages, createAbsenceRequestSchema, updateAbsenceRequestSchema } from './absences';

describe('ausencias (F-11)', () => {
  it('[F-11] one day without the day until, or a range with the day until the same or later', () => {
    expect(createAbsenceRequestSchema.parse({ startDate: '2026-12-16', direction: 'BOTH' })).toEqual({
      startDate: '2026-12-16',
      direction: 'BOTH',
    });
    for (const endDate of ['2026-12-16', '2026-12-17']) {
      expect(
        createAbsenceRequestSchema.safeParse({ startDate: '2026-12-16', endDate, direction: 'RETURN' }).success,
      ).toBe(true);
    }
    const reversed = createAbsenceRequestSchema.safeParse({
      startDate: '2026-12-16',
      endDate: '2026-12-15',
      direction: 'OUTBOUND',
    });
    expect(reversed.error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
      { path: ['endDate'], message: absenceMessages.endBeforeStart },
    ]);
  });

  it('[F-11] a date has to be a real day', () => {
    const bad = createAbsenceRequestSchema.safeParse({ startDate: '16/12/2026', direction: 'BOTH' });
    expect(bad.error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([
      { path: ['startDate'], message: 'Elegí una fecha.' },
    ]);
    expect(updateAbsenceRequestSchema.safeParse({ endDate: '2026-02-30' }).success).toBe(false);
  });
});
