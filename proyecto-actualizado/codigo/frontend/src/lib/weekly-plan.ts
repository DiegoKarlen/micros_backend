import type { WeeklyPlan } from '@micros/shared';
import { t } from '../i18n';
import { enumerate } from './format';

type Entry = WeeklyPlan['entries'][number];

const WEEK = '1,2,3,4,5';

/**
 * El plan de un sentido, en palabras: qué días va a cada domicilio (R-09). El destino se dice solo
 * si no es el de siempre.
 */
export function describePlan(entries: Entry[], direction: Entry['direction'], usualDestinationId: string): string[] {
  const groups = new Map<string, number[]>();
  for (const { address, destination, weekday, ...entry } of entries) {
    if (entry.direction !== direction) continue;
    const label =
      destination.id === usualDestinationId
        ? address.shortName
        : t('plan.otherDestination', { address: address.shortName, destination: destination.name });
    groups.set(label, [...(groups.get(label) ?? []), weekday]);
  }
  return [...groups].map(([address, days]) =>
    t('plan.days', {
      address,
      days: days.join() === WEEK ? t('plan.week') : enumerate(days.map((day) => t(`weekdays.${day}`))),
    }),
  );
}
