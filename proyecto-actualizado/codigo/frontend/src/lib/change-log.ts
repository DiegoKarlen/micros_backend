import { countryOf, timeZoneLabel, type ChangeLogEntry } from '@micros/shared';
import i18next from 'i18next';
import { t } from '../i18n';
import { enumerate, shortDate } from './format';
import { dayLabel } from './routes';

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
const CHOSEN = new Set(['status', 'role', 'type', 'direction']);

/** Un valor como lo lee una persona: «Sí», «Inactivo», «lunes y martes», «5/3/2027». */
function valueOf(field: string, value: unknown): string {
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
  // Un día sin hora se muestra tal cual, sin pasar por la zona horaria; con hora, solo la fecha.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dayLabel(value);
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return shortDate(value);
  return value;
}

export type FieldChange = { field: string; label: string; before?: string; after: string };

/**
 * El antes y el después de cada campo que cambió (RN-71). Solo los que tienen nombre en es.json:
 * los ids y las coordenadas no le dicen nada a la empresa. Al crear, solo el valor nuevo.
 */
export function fieldChanges({ before, after }: ChangeLogEntry): FieldChange[] {
  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return fields
    .filter((field) => known(`changeLog.fields.${field}`))
    .filter((field) => JSON.stringify(before?.[field]) !== JSON.stringify(after?.[field]))
    .map((field) => ({
      field,
      label: t(`changeLog.fields.${field}`),
      ...(before && { before: valueOf(field, before[field]) }),
      after: valueOf(field, after?.[field]),
    }));
}

const dateTime = new Intl.DateTimeFormat('es-UY', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' });

/** «22/12/26, 7:16» */
export const changedAt = (iso: string) => dateTime.format(new Date(iso));
