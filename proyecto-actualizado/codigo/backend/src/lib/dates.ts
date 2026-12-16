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
