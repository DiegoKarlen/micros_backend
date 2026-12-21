import type { RouteDetail } from '@micros/shared';
import type { Pin } from '../components/map/Map';
import { t } from '../i18n';
import { enumerate } from './format';

/** «Lun a vie», «Todos los días» o «lun, mié y vie». */
export function describeDays(days: number[]): string {
  const key = days.join();
  if (key === '1,2,3,4,5') return t('routes.weekdays');
  if (key === '1,2,3,4,5,6,7') return t('routes.everyDay');
  return enumerate(days.map((day) => t(`routes.short.${day}`)));
}

/** Los destinos van con letra: A, B, C… */
/** «21/12/2026», sin pasar por la hora: la fecha es la misma en cualquier zona. */
export const dayLabel = (iso: string) => iso.split('-').reverse().map(Number).join('/');

export const destinationBadge = (index: number) => String.fromCharCode(65 + index);

/** «2026-12-21», el día de la compu, que es el de la empresa (no se mira la hora del servidor). */
export function isoDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * Por dónde pasa, en orden, para el mapa (R-03): en la ida primero las casas y al final los destinos;
 * en la vuelta, al revés. Cada parada dice quiénes suben ahí.
 */
export function routePins(route: RouteDetail): Pin[] {
  const stops = route.stops.map((stop, index): Pin => ({
    id: `stop-${stop.id}`,
    label: stop.passengers.length
      ? `${stop.name}: ${enumerate(stop.passengers.map((one) => one.firstName))}`
      : stop.name,
    badge: String(index + 1),
    lat: stop.lat,
    lng: stop.lng,
  }));
  const destinations = route.destinations.map((destination, index): Pin => ({
    id: `destination-${destination.id}`,
    label: destination.name,
    badge: destinationBadge(index),
    kind: 'destination',
    lat: destination.lat,
    lng: destination.lng,
  }));
  return route.direction === 'OUTBOUND' ? [...stops, ...destinations] : [...destinations, ...stops];
}
