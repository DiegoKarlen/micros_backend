import { describe, expect, it } from 'vitest';
import { dueDateOf, feeStateOf, firstFeeMonth, nextMonth } from '../src/lib/fees';

describe('cuentas de las mensualidades (C-03, RN-62, D-51)', () => {
  it('[C-03] the next month, also across the year', () => {
    expect(nextMonth('2026-11')).toBe('2026-12');
    expect(nextMonth('2026-12')).toBe('2027-01');
    expect(nextMonth('2026-09')).toBe('2026-10');
  });

  it('[D-51] the fee of a month falls due that same month, paid in advance', () => {
    expect(dueDateOf('2026-11', 5)).toBe('2026-11-05');
    expect(dueDateOf('2026-02', 28)).toBe('2026-02-28');
  });

  it('[D-51] the first month is the one of the first active child, even if its due date already passed', () => {
    expect(firstFeeMonth('2026-11-20')).toBe('2026-11');
    expect(firstFeeMonth('2026-12-01')).toBe('2026-12');
    const state = feeStateOf({
      firstMonth: firstFeeMonth('2026-11-20'),
      paidMonths: new Set(),
      dueDay: 5,
      daysBefore: 3,
      today: '2026-11-20',
    });
    expect(state).toEqual({
      status: 'OVERDUE',
      owedSince: '2026-11',
      next: { month: '2026-11', dueDate: '2026-11-05' },
    });
  });

  const state = (today: string, paid: string[] = [], daysBefore = 3) =>
    feeStateOf({ firstMonth: '2026-11', paidMonths: new Set(paid), dueDay: 5, daysBefore, today });

  it('[C-03] up to date before the warning days, due soon from them through the due day, overdue the day after', () => {
    expect(state('2026-11-01')).toEqual({
      status: 'UP_TO_DATE',
      owedSince: null,
      next: { month: '2026-11', dueDate: '2026-11-05' },
    });
    expect(state('2026-11-02').status).toBe('DUE_SOON');
    expect(state('2026-11-05')).toEqual({
      status: 'DUE_SOON',
      owedSince: null,
      next: { month: '2026-11', dueDate: '2026-11-05' },
    });
    expect(state('2026-11-06')).toEqual({
      status: 'OVERDUE',
      owedSince: '2026-11',
      next: { month: '2026-11', dueDate: '2026-11-05' },
    });
    // Sin días de aviso previo, solo el día del vencimiento está por vencer.
    expect(state('2026-11-04', [], 0).status).toBe('UP_TO_DATE');
    expect(state('2026-11-05', [], 0).status).toBe('DUE_SOON');
  });

  it('[C-03] [C-05] paid months move the next one; the oldest unpaid is what it owes since', () => {
    expect(state('2026-11-20', ['2026-11'])).toEqual({
      status: 'UP_TO_DATE',
      owedSince: null,
      next: { month: '2026-12', dueDate: '2026-12-05' },
    });
    expect(state('2026-12-03', ['2026-11']).status).toBe('DUE_SOON');
    // Un hueco: debe desde el mes sin pagar, aunque haya pagado los de después.
    expect(state('2027-01-10', ['2026-12', '2027-01'])).toEqual({
      status: 'OVERDUE',
      owedSince: '2026-11',
      next: { month: '2026-11', dueDate: '2026-11-05' },
    });
    // Pagado por adelantado: al día hasta el vencimiento del mes siguiente al último pagado.
    expect(state('2026-11-06', ['2026-11', '2026-12', '2027-01'])).toEqual({
      status: 'UP_TO_DATE',
      owedSince: null,
      next: { month: '2027-02', dueDate: '2027-02-05' },
    });
    // Un mes pagado de antes del primero no cuenta.
    expect(state('2026-11-06', ['2026-10']).status).toBe('OVERDUE');
  });
});
