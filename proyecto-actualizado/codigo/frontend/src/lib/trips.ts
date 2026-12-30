import type { ExportTripsQuery, Trip, TripPassengerStatus, TripSummary } from '@micros/shared';
import type { Pin } from '../components/map/Map';
import { t } from '../i18n';
import { enumerate, fullName } from './format';
import { addDays, dayLabel, destinationBadge, isoDate } from './routes';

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
export function tripTimes(
  { status, startedAt, finishedAt }: Pick<TripSummary, 'status' | 'startedAt' | 'finishedAt'>,
  timeZone: string,
): string {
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

/** Quienes subieron, aunque ya hayan bajado. */
const gotOn = (status: TripPassengerStatus) => status === 'BOARDED' || status === 'DROPPED_OFF';

/** Cuántos subieron de los que viajaban, y con nombre los que no: «Lucía López no estaba». */
export function tripAttendance({ passengers }: Trip) {
  const named = (status: TripPassengerStatus, key: 'noShow' | 'notRiding' | 'unmarked') => {
    const names = passengers.filter((one) => one.status === status).map((one) => fullName(one.passenger));
    return names.length > 0 ? [t(`trips.named.${key}`, { count: names.length, names: enumerate(names) })] : [];
  };
  return {
    boarded: passengers.filter(({ status }) => gotOn(status)).length,
    total: passengers.filter(({ status }) => status !== 'NOT_RIDING').length,
    others: [...named('NO_SHOW', 'noShow'), ...named('NOT_RIDING', 'notRiding'), ...named('PENDING', 'unmarked')],
  };
}

/** Lo que se marcó de alguien en su casa: en la ida sube ahí; en la vuelta, baja. */
function homeMark(status: TripPassengerStatus, outbound: boolean) {
  if (status === 'NO_SHOW') return 'noShow';
  if (status === 'NOT_RIDING') return 'notRiding';
  if (status === 'PENDING') return 'unmarked';
  if (outbound) return 'boarded';
  return status === 'DROPPED_OFF' ? 'droppedOff' : 'notDroppedOff';
}

/** Las paradas del viaje en orden, para el mapa y la lista, con lo que marcó el conductor en cada una (H-01). */
export function tripStops({ stops, passengers, direction }: Trip, timeZone: string): (Pin & { detail: string[] })[] {
  const outbound = direction === 'OUTBOUND';
  let homes = 0;
  let destinations = 0;
  return stops.map(({ id, type, name, lat, lng, arrivedAt, departedAt }) => {
    if (type === 'ADDRESS') {
      const here = passengers.filter(({ homeStopId }) => homeStopId === id);
      const detail = here.map(({ passenger, status }) =>
        t(`trips.marks.${homeMark(status, outbound)}`, { name: passenger.firstName }),
      );
      return { id, label: name, badge: String(++homes), kind: 'stop', lat, lng, detail };
    }
    // En la ida se baja con «Llegué a»; en la vuelta se sale con «Salí de» (RN-43, RN-47).
    const at = outbound ? arrivedAt : departedAt;
    const count = passengers.filter(
      ({ destinationStopId, status }) =>
        destinationStopId === id && (outbound ? status === 'DROPPED_OFF' : gotOn(status)),
    ).length;
    const key = outbound ? 'arrived' : 'departed';
    const detail = at
      ? [t(`trips.${key}`, { time: timeIn(at, timeZone) }), t(`trips.${key}Count`, { count })]
      : [t(`trips.${key}Unmarked`)];
    return { id, label: name, badge: destinationBadge(destinations++), kind: 'destination', lat, lng, detail };
  });
}

/** «14 km» o «13,7 km» */
export const distance = (km: number) => t('trips.distance', { km: km.toLocaleString('es-UY') });

/** «46 min» o «1 h 10 min» */
export const duration = (minutes: number) =>
  minutes < 60
    ? t('trips.minutes', { minutes })
    : t('trips.hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });

/** El nombre del Excel, como lo arma la API (doc 8): el navegador no deja leer el que manda. */
export function exportName({ from, to }: ExportTripsQuery, today: string): string {
  return `viajes-${[from, to].filter(Boolean).join('-a-') || today}.xlsx`;
}
