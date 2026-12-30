/** Fechas sin hora como `AAAA-MM-DD`, siempre en la zona horaria de la empresa (RNF-19). */

/** El día de hoy (o de `instant`) en una zona horaria. */
export function dateInZone(instant: Date, timeZone: string): string {
  // en-CA da el formato AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    instant,
  );
}

/** La hora `HH:MM` de `instant` en una zona horaria. */
export function timeInZone(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    instant,
  );
}

/** Suma días a una fecha `AAAA-MM-DD`. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Cuántos días van de `from` a `to` (fechas `AAAA-MM-DD`); negativo si `to` es antes. */
export const daysBetween = (from: string, to: string): number =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;

/** Para guardar en una columna DATE con Prisma. */
export const toDbDate = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** Lo que devuelve Prisma de una columna DATE, como `AAAA-MM-DD`. */
export const fromDbDate = (value: Date): string => value.toISOString().slice(0, 10);

/** Cuántos milisegundos está adelantada la hora local de `timeZone` respecto de UTC en ese instante. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts: Record<string, number> = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(instant)
      .map((part) => [part.type, Number(part.value)]),
  );
  const part = (type: string) => parts[type]!;
  const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return local - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * El instante en que el reloj de `timeZone` marca ese día y esa hora (`HH:MM`), por ejemplo el
 * comienzo de un día de la empresa para filtrar por fecha (RNF-19).
 */
export function zonedDateTime(date: string, time: string, timeZone: string): Date {
  const asUtc = new Date(`${date}T${time}:00Z`).getTime();
  // Se corrige dos veces por si en el medio cambia el horario de verano.
  const first = asUtc - zoneOffsetMs(new Date(asUtc), timeZone);
  return new Date(asUtc - zoneOffsetMs(new Date(first), timeZone));
}

/** El día de vencimiento de ese mes (`month` desde 0; 12 es enero del año siguiente). En los meses sin ese día, el último (D-42). */
function dueDateIn(year: number, month: number, billingDay: number): string {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(billingDay, lastDay))).toISOString().slice(0, 10);
}

/** El primer vencimiento (`billingDay` de cada mes, D-42) en `date` o después. */
export function firstDueDateFrom(date: string, billingDay: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1;
  const sameMonth = dueDateIn(year, month, billingDay);
  return sameMonth >= date ? sameMonth : dueDateIn(year, month + 1, billingDay);
}

/** El vencimiento del mes siguiente al de `dueDate` (D-42): el 31/1 con día 31 da el 28/2. */
export function nextDueDate(dueDate: string, billingDay: number): string {
  return dueDateIn(Number(dueDate.slice(0, 4)), Number(dueDate.slice(5, 7)), billingDay);
}

/** Día de la semana de una fecha `AAAA-MM-DD`: 1 (lunes) a 7 (domingo). */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

/** Para guardar una hora `HH:MM` en una columna TIME con Prisma, y para leerla. */
export const toDbTime = (time: string): Date => new Date(`1970-01-01T${time}:00Z`);
export const fromDbTime = (value: Date): string => value.toISOString().slice(11, 16);

/** La hora `HH:MM` que es `minutes` después; pasada la medianoche, la del día siguiente. */
export const addMinutes = (time: string, minutes: number): string =>
  fromDbTime(new Date(toDbTime(time).getTime() + minutes * 60_000));

/** Cuántos minutos van de una hora a otra del mismo día; negativo si es antes. */
export const minutesBetween = (from: string, to: string): number =>
  (toDbTime(to).getTime() - toDbTime(from).getTime()) / 60_000;
