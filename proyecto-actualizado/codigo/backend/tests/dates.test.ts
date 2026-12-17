import { describe, expect, it } from 'vitest';
import { addDays, dateInZone, fromDbDate, toDbDate } from '../src/lib/dates';

describe('dates without time (RNF-19)', () => {
  it('[RNF-19] today depends on the time zone of the company', () => {
    const instant = new Date('2026-12-16T02:00:00Z');
    expect(dateInZone(instant, 'America/Montevideo')).toBe('2026-12-15');
    expect(dateInZone(instant, 'Europe/Madrid')).toBe('2026-12-16');
  });

  it('[RNF-19] adds days across months and years', () => {
    expect(addDays('2026-12-16', 15)).toBe('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('[RNF-19] a DATE column is midnight UTC, and back as YYYY-MM-DD', () => {
    expect(toDbDate('2026-12-31')).toEqual(new Date('2026-12-31T00:00:00.000Z'));
    expect(fromDbDate(new Date('2026-12-31T00:00:00.000Z'))).toBe('2026-12-31');
  });
});
