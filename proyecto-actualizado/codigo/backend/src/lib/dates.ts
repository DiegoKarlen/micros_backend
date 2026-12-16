/** Fechas sin hora como `AAAA-MM-DD`, siempre en la zona horaria de la empresa (RNF-19). */

/** El día de hoy (o de `instant`) en una zona horaria. */
export function dateInZone(instant: Date, timeZone: string): string {
  // en-CA da el formato AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    instant,
  );
}

/** Suma días a una fecha `AAAA-MM-DD`. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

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
