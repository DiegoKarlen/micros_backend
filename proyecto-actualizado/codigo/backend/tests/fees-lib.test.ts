import { describe, expect, it } from 'vitest';
import { dueDateOf, feeNoticeTexts, feeStateOf, firstFeeMonth, nextMonth, remindsToday } from '../src/lib/fees';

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

describe('cuándo sale un recordatorio (C-06, D-54)', () => {
  const settings = { reminderDaysBefore: 3, remindOnDueDay: true, repeatEveryDays: 3 };
  const due = (status: 'UP_TO_DATE' | 'DUE_SOON' | 'OVERDUE') => ({
    status,
    owedSince: status === 'OVERDUE' ? '2026-12' : null,
    next: { month: '2026-12', dueDate: '2026-12-10' },
  });

  it('[C-06] some days before, only that day; then on the due date', () => {
    expect(remindsToday(due('UP_TO_DATE'), settings, '2026-12-06')).toBe(false);
    expect(remindsToday(due('DUE_SOON'), settings, '2026-12-07')).toBe(true);
    expect(remindsToday(due('DUE_SOON'), settings, '2026-12-08')).toBe(false);
    expect(remindsToday(due('DUE_SOON'), settings, '2026-12-09')).toBe(false);
    expect(remindsToday(due('DUE_SOON'), settings, '2026-12-10')).toBe(true);
    expect(remindsToday(due('DUE_SOON'), { ...settings, remindOnDueDay: false }, '2026-12-10')).toBe(false);
    expect(remindsToday(due('DUE_SOON'), { ...settings, reminderDaysBefore: 0 }, '2026-12-10')).toBe(true);
    expect(remindsToday(due('UP_TO_DATE'), { ...settings, reminderDaysBefore: 0 }, '2026-12-07')).toBe(false);
  });

  it('[C-06] overdue, every N days from the due date; with 0, never again', () => {
    expect(remindsToday(due('OVERDUE'), settings, '2026-12-11')).toBe(false);
    expect(remindsToday(due('OVERDUE'), settings, '2026-12-12')).toBe(false);
    expect(remindsToday(due('OVERDUE'), settings, '2026-12-13')).toBe(true);
    expect(remindsToday(due('OVERDUE'), settings, '2026-12-16')).toBe(true);
    // Cruza fin de mes y de año.
    expect(remindsToday(due('OVERDUE'), settings, '2027-01-02')).toBe(false);
    expect(remindsToday(due('OVERDUE'), settings, '2027-01-03')).toBe(true);
    expect(remindsToday(due('OVERDUE'), { ...settings, repeatEveryDays: 1 }, '2026-12-11')).toBe(true);
    expect(remindsToday(due('OVERDUE'), { ...settings, repeatEveryDays: 0 }, '2026-12-13')).toBe(false);
  });

  it('[C-06] the title says when it is due, or since when it is overdue', () => {
    expect(feeNoticeTexts.reminder(due('DUE_SOON'))).toBe('Cuota del micro · vence el 10/12');
    expect(feeNoticeTexts.reminder(due('UP_TO_DATE'))).toBe('Cuota del micro · vence el 10/12');
    expect(feeNoticeTexts.reminder(due('OVERDUE'))).toBe('Cuota del micro · vencida desde el 10/12');
  });
});
