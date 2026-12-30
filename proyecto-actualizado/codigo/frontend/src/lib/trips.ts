import type { ExportTripsQuery, TripSummary } from '@micros/shared';
import { t } from '../i18n';
import { addDays, dayLabel, isoDate } from './routes';

/** «2026-12-21», qué día es en esa zona horaria (el formato sueco es el de las fechas de la API). */
export const todayIn = (timeZone: string) => new Date().toLocaleDateString('sv-SE', { timeZone });

/** El día que cae `days` días antes de otro. */
export const daysBefore = (day: string, days: number) => isoDate(addDays(new Date(`${day}T12:00:00`), -days));

/** «Hoy», «Ayer» o «21/12/2026». */
export function tripDay(date: string, today: string): string {
  if (date === today) return t('trips.today');
  return date === daysBefore(today, 1) ? t('trips.yesterday') : dayLabel(date);
}

const timeIn = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleTimeString('es-UY', { timeStyle: 'short', hourCycle: 'h23', timeZone });

/**
 * «07:00 a 07:46», en la hora de la empresa (RNF-19). Si se cerró solo, la hora de cierre es la de la
 * tarea que lo cerró y no la del viaje (RN-45): se dice solo a qué hora salió.
 */
export function tripTimes({ status, startedAt, finishedAt }: TripSummary, timeZone: string): string {
  const start = timeIn(startedAt, timeZone);
  if (!finishedAt || status === 'AUTO_CLOSED') return t('trips.since', { start });
  return t('trips.times', { start, end: timeIn(finishedAt, timeZone) });
}

/** Cuántos subieron de los que viajaban, y aparte los demás: «7 de 8» y «1 no estaba · 2 no viajaban». */
export function tripPassengers({ passengers: { boarded, noShow, notRiding, unmarked } }: TripSummary) {
  const others = [
    ['noShow', noShow],
    ['notRiding', notRiding],
    ['unmarked', unmarked],
  ] as const;
  return {
    boarded: t('trips.boardedOf', { boarded, total: boarded + noShow + unmarked }),
    others: others
      .filter(([, count]) => count > 0)
      .map(([key, count]) => t(`trips.${key}`, { count }))
      .join(' · '),
  };
}

/** El nombre del Excel, como lo arma la API (doc 8): el navegador no deja leer el que manda. */
export function exportName({ from, to }: ExportTripsQuery, today: string): string {
  return `viajes-${[from, to].filter(Boolean).join('-a-') || today}.xlsx`;
}
