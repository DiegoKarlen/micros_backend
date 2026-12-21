import type { WeeklyPlan } from '@micros/shared';

export type Direction = WeeklyPlan['entries'][number]['direction'];
type Cell = { addressId: string; destination?: { id: string; name: string } };
/** El plan mientras se edita: lo elegido para cada día y sentido. */
export type PlanDraft = Record<string, Cell | undefined>;

const WORKDAYS = [1, 2, 3, 4, 5];

export const cellKey = (weekday: number, direction: Direction) => `${weekday}${direction}`;

/** El plan guardado, para editarlo. El destino se anota solo si no es el de siempre. */
export const toDraft = ({ entries }: WeeklyPlan, usualDestinationId: string): PlanDraft =>
  Object.fromEntries(
    entries.map(({ weekday, direction, address, destination }) => [
      cellKey(weekday, direction),
      { addressId: address.id, ...(destination.id !== usualDestinationId && { destination }) },
    ]),
  );

/** De lunes a viernes, y el sábado o el domingo si el plan ya los tiene. */
export const daysOf = ({ entries }: WeeklyPlan) =>
  [...new Set([...WORKDAYS, ...entries.map(({ weekday }) => weekday)])].sort();

/** El mismo domicilio de lunes a viernes en un sentido, y siempre al destino del pasajero. */
export const everyDay = (draft: PlanDraft, direction: Direction, addressId: string | undefined): PlanDraft => ({
  ...draft,
  ...Object.fromEntries(WORKDAYS.map((day) => [cellKey(day, direction), addressId ? { addressId } : undefined])),
});

/** Si es igual de lunes a viernes, sin otros días ni otros destinos. Un plan vacío también: es lo de siempre (R-09). */
export const isEveryDay = (draft: PlanDraft, directions: Direction[]) =>
  directions.every((direction) => {
    const monday = draft[cellKey(1, direction)]?.addressId;
    return [1, 2, 3, 4, 5, 6, 7].every((day) => {
      const cell = draft[cellKey(day, direction)];
      return !cell?.destination && cell?.addressId === (WORKDAYS.includes(day) ? monday : undefined);
    });
  });

/**
 * Lo que se manda a la API. Si es igual todos los días van los cinco aunque falte elegir, para
 * marcar qué falta; si no, un día sin domicilio es un día que no viaja.
 */
export const toEntries = (draft: PlanDraft, days: number[], directions: Direction[], same: boolean) =>
  (same ? WORKDAYS : days).flatMap((weekday) =>
    directions
      .map((direction) => ({ weekday, direction, cell: draft[cellKey(weekday, direction)] }))
      .filter(({ cell }) => same || cell)
      .map(({ cell, ...entry }) => ({ ...entry, addressId: cell?.addressId, destinationId: cell?.destination?.id })),
  );
