import { addDays } from './dates';

/** Al día, por vencer (dentro de los días de aviso previo) o vencida (C-03, RN-62). */
export type FeeStatus = 'UP_TO_DATE' | 'DUE_SOON' | 'OVERDUE';

/** El mes que sigue a `month` (AAAA-MM). */
export function nextMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const index = Number(month.slice(5, 7));
  return index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
}

/** Cuándo vence la cuota de ese mes: se paga por adelantado, el día de vencimiento del mismo mes (D-51). */
export const dueDateOf = (month: string, dueDay: number): string => `${month}-${String(dueDay).padStart(2, '0')}`;

/**
 * El primer mes que debe una familia: el del día en que tuvo su primer chico activo (D-51). Activo el
 * 20/11 con vencimiento el 5, debe noviembre, que ya está vencido.
 */
export const firstFeeMonth = (activatedOn: string): string => activatedOn.slice(0, 7);

export interface FeeState {
  status: FeeStatus;
  /** El mes más viejo vencido sin pagar; null si no debe nada (C-05). */
  owedSince: string | null;
  /** El mes más viejo sin pagar y su vencimiento: el que marca «Registrar pago» (C-04). */
  next: { month: string; dueDate: string };
}

/**
 * El estado de la cuota de una familia hoy (C-03, RN-62), que no se guarda: sale de su primer mes,
 * los meses pagados y el día de vencimiento. El día del vencimiento todavía está por vencer; vence
 * desde el día siguiente.
 */
export function feeStateOf(input: {
  firstMonth: string;
  paidMonths: ReadonlySet<string>;
  dueDay: number;
  daysBefore: number;
  today: string;
}): FeeState {
  const { paidMonths, dueDay, daysBefore, today } = input;
  let month = input.firstMonth;
  while (paidMonths.has(month)) month = nextMonth(month);
  const dueDate = dueDateOf(month, dueDay);
  const next = { month, dueDate };
  if (dueDate < today) return { status: 'OVERDUE', owedSince: month, next };
  const status = addDays(dueDate, -daysBefore) <= today ? 'DUE_SOON' : 'UP_TO_DATE';
  return { status, owedSince: null, next };
}

/** Cuántos días hay de `from` a `to` (AAAA-MM-DD). */
const daysFrom = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * Si hoy le toca un recordatorio a la familia (C-06, D-54): el primero `reminderDaysBefore` días antes
 * del vencimiento (0: ninguno antes), el día del vencimiento si `remindOnDueDay`, y mientras siga
 * vencida, cada `repeatEveryDays` días desde el vencimiento más viejo que debe (0: no se repite). Uno
 * por día aunque deba varios meses. Si ya pagó por adelantado, el vencimiento es el del mes siguiente.
 */
export function remindsToday(
  state: FeeState,
  settings: { reminderDaysBefore: number; remindOnDueDay: boolean; repeatEveryDays: number },
  today: string,
): boolean {
  const { dueDate } = state.next;
  if (state.status === 'OVERDUE') {
    // Con 0 la cuenta da NaN, que nunca es 0: no se repite.
    return daysFrom(dueDate, today) % settings.repeatEveryDays === 0;
  }
  if (today === dueDate) return settings.remindOnDueDay;
  // Con 0 sería el día del vencimiento, que ya se resolvió arriba: ninguno antes.
  return today === addDays(dueDate, -settings.reminderDaysBefore);
}

/** «10/01» de «2027-01-10». */
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

export const feeNoticeTexts = {
  /** El título del recordatorio; el texto es el que redacta la empresa (C-07). */
  reminder: (state: FeeState) =>
    state.status === 'OVERDUE'
      ? `Cuota del micro · vencida desde el ${dayMonth(state.next.dueDate)}`
      : `Cuota del micro · vence el ${dayMonth(state.next.dueDate)}`,
  upToDate: 'Quedaste al día con la cuota',
  upToDateBody: 'La empresa registró tu pago. ¡Gracias!',
};
