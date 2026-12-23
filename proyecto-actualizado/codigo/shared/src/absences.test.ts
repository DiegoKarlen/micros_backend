import { describe, expect, it } from 'vitest';
import {
  absenceMessages,
  attendanceQuerySchema,
  createAbsenceRequestSchema,
  updateAbsenceRequestSchema,
} from './absences';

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

describe('asistencia (H-03)', () => {
  it('[H-03] a period with both days, the day until not before the day from', () => {
    expect(attendanceQuerySchema.parse({ from: '2026-12-01', to: '2026-12-01' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-01',
    });
    const issues = (query: object) =>
      attendanceQuerySchema.safeParse(query).error?.issues.map(({ path, message }) => ({ path, message }));
    expect(issues({ from: '2026-12-02', to: '2026-12-01' })).toEqual([
      { path: ['to'], message: 'La fecha hasta tiene que ser igual o posterior a la fecha desde.' },
    ]);
    expect(issues({ from: '01/12/2026', to: '2026-12-01' })).toEqual([
      { path: ['from'], message: 'Revisá la fecha desde: tiene que ser AAAA-MM-DD.' },
    ]);
    expect(issues({ from: '2026-12-01' })).toEqual([
      { path: ['to'], message: 'Revisá la fecha hasta: tiene que ser AAAA-MM-DD.' },
    ]);
  });
});
