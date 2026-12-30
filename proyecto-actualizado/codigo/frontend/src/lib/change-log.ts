import { countryOf, timeZoneLabel, type ChangeLogEntry } from '@micros/shared';
import i18next from 'i18next';
import { t } from '../i18n';
import { enumerate } from './format';
import { dayLabel } from './routes';
import { daysBefore, todayIn } from './trips';

const known = (key: string) => i18next.exists(key);

/** «Pasajero dado de baja», o el tipo de dato y la acción si no tiene un título propio. */
export function changeTitle({ entity, action }: ChangeLogEntry) {
  const own = `changeLog.titles.${entity}.${action}`;
  if (known(own)) return t(own);
  const entityKey = `changeLog.entities.${entity}`;
  return t('changeLog.titles.other', {
    entity: known(entityKey) ? t(entityKey) : entity,
    action: t(`changeLog.actions.${action}`),
  });
}

/** Los campos que tienen un valor que se elige de una lista: se muestran con su nombre. */
const CHOSEN = new Set(['status', 'role', 'type', 'direction', 'source', 'driverPermission', 'suspensionReason']);

/** Un valor como lo lee una persona: «Sí», «Inactivo», «lunes y martes», «5/3/2027». */
function valueOf(field: string, value: unknown, companyZone: string): string {
  if (value === null || value === undefined || value === '') return t('changeLog.emptyValue');
  if (typeof value === 'boolean') return t(value ? 'changeLog.yes' : 'changeLog.no');
  if (field === 'weekdays' && Array.isArray(value)) {
    return enumerate(value.map((day) => t(`weekdays.${String(day)}`)));
  }
  if (typeof value !== 'string') return String(value);
  if (field === 'country') return countryOf(value)?.name ?? value;
  if (field === 'timeZone') return timeZoneLabel(value);
  if (CHOSEN.has(field)) {
    const key = `changeLog.values.${value}`;
    return known(key) ? t(key) : value;
  }
  // Un día sin hora se muestra tal cual, sin pasar por la zona horaria; con hora, el día en la empresa.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dayLabel(value);
  if (field === 'month') return monthLabel(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return dayLabel(dayIn(companyZone, new Date(value)));
  return value;
}

/** «2026-12» como «diciembre de 2026». */
const monthLabel = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('es-UY', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export type FieldChange = { field: string; label: string; before?: string; after: string };

/**
 * El antes y el después de cada campo que cambió (RN-71). Solo los que tienen nombre en es.json:
 * los ids y las coordenadas no le dicen nada a la empresa. Al crear, solo el valor nuevo.
 */
export function fieldChanges({ before, after }: ChangeLogEntry, companyZone: string): FieldChange[] {
  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return fields
    .filter((field) => known(`changeLog.fields.${field}`))
    .filter((field) => JSON.stringify(before?.[field]) !== JSON.stringify(after?.[field]))
    .map((field) => ({
      field,
      label: t(`changeLog.fields.${field}`),
      ...(before && { before: valueOf(field, before[field], companyZone) }),
      after: valueOf(field, after?.[field], companyZone),
    }));
}

/** «22/12/26, 7:16», en la hora de la empresa (RNF-19). */
export const changedAt = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23', timeZone });

/** «2026-12-22», qué día es en esa zona horaria (el formato sueco es el de las fechas de la API). */
const dayIn = (timeZone: string, date: Date) => date.toLocaleDateString('sv-SE', { timeZone });

/** El primero de los últimos 30 días de la empresa, contando hoy (RNF-19). */
export const last30DaysFrom = (timeZone: string) => daysBefore(todayIn(timeZone), 29);
