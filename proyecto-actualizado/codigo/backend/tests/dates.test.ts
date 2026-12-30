import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  addMinutes,
  dateInZone,
  firstDueDateFrom,
  fromDbDate,
  fromDbTime,
  minutesBetween,
  nextDueDate,
  toDbDate,
  toDbTime,
  weekdayOf,
  zonedDateTime,
} from '../src/lib/dates';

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

describe('local time of a time zone (RNF-19)', () => {
  it('[RNF-19] converts a local date and time to the UTC instant', () => {
    expect(zonedDateTime('2026-12-16', '03:00', 'America/Montevideo')).toEqual(new Date('2026-12-16T06:00:00Z'));
    expect(zonedDateTime('2026-12-16', '00:00', 'UTC')).toEqual(new Date('2026-12-16T00:00:00Z'));
    expect(zonedDateTime('2026-12-16', '09:30', 'Asia/Kolkata')).toEqual(new Date('2026-12-16T04:00:00Z'));
  });

  it('[RNF-19] follows daylight saving time', () => {
    expect(zonedDateTime('2026-07-01', '03:00', 'Europe/Madrid')).toEqual(new Date('2026-07-01T01:00:00Z'));
    expect(zonedDateTime('2026-12-01', '03:00', 'Europe/Madrid')).toEqual(new Date('2026-12-01T02:00:00Z'));
    // El día del cambio (29/3/2026, a las 2 pasa a las 3), después del salto.
    expect(zonedDateTime('2026-03-29', '04:00', 'Europe/Madrid')).toEqual(new Date('2026-03-29T02:00:00Z'));
    // Justo antes del salto: a esa hora UTC ya es verano, pero la hora local todavía es de invierno.
    expect(zonedDateTime('2026-03-29', '01:30', 'Europe/Madrid')).toEqual(new Date('2026-03-29T00:30:00Z'));
  });
});

describe('días y horas de un recorrido (R-06)', () => {
  it('[R-06] the week goes from Monday (1) to Sunday (7)', () => {
    expect(['2026-12-14', '2026-12-16', '2026-12-19', '2026-12-20'].map(weekdayOf)).toEqual([1, 3, 6, 7]);
  });

  it('[R-06] a TIME column is that hour in UTC, and back as HH:MM', () => {
    expect(toDbTime('07:30')).toEqual(new Date('1970-01-01T07:30:00Z'));
    expect(fromDbTime(new Date('1970-01-01T07:30:00Z'))).toBe('07:30');
  });

  it('[R-06] adds and counts minutes', () => {
    expect(addMinutes('07:50', 15)).toBe('08:05');
    expect(addMinutes('23:50', 15)).toBe('00:05');
    expect(minutesBetween('07:50', '08:05')).toBe(15);
    expect(minutesBetween('08:05', '07:50')).toBe(-15);
  });
});

describe('vencimientos de la membresía (D-42)', () => {
  it('[D-42] the first due date on or after a day, with the last day of shorter months', () => {
    expect(firstDueDateFrom('2026-12-16', 16)).toBe('2026-12-16');
    expect(firstDueDateFrom('2026-12-17', 16)).toBe('2027-01-16');
    expect(firstDueDateFrom('2026-12-15', 16)).toBe('2026-12-16');
    expect(firstDueDateFrom('2027-02-01', 31)).toBe('2027-02-28');
    expect(firstDueDateFrom('2028-02-29', 30)).toBe('2028-02-29');
    expect(firstDueDateFrom('2026-11-30', 31)).toBe('2026-11-30');
    expect(firstDueDateFrom('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('[D-42] the next due date keeps the day of the company, or the last day of the month', () => {
    expect(nextDueDate('2026-12-16', 16)).toBe('2027-01-16');
    expect(nextDueDate('2027-01-31', 31)).toBe('2027-02-28');
    expect(nextDueDate('2027-02-28', 31)).toBe('2027-03-31');
    expect(nextDueDate('2028-01-30', 30)).toBe('2028-02-29');
    expect(nextDueDate('2026-11-30', 31)).toBe('2026-12-31');
  });

  it('[P-17] counts the days between two dates, across months and years', () => {
    expect(daysBetween('2026-12-16', '2026-12-16')).toBe(0);
    expect(daysBetween('2026-12-16', '2027-01-15')).toBe(30);
    expect(daysBetween('2027-03-01', '2027-02-27')).toBe(-2);
  });
});
