import type { RouteDay } from '@micros/shared';
import { addMinutes, weekdayOf } from '../lib/dates';
import { minutesAlong, type RouteDistances } from '../lib/route-distances';
import { inOrder, peakOf, planDay, type DayPoint } from '../lib/route-plan';
import type { RouteRecord, RouteRepository } from '../repositories/route.repository';
import type { CompanyScope } from '../repositories/company-scope';
import { companyScopeOf, type Access } from './permission.service';
import { occupancyOf, person, type RouteEditor } from './route-editor';

/** DayPlanService (doc 8, módulo 11): cómo queda un recorrido en una fecha (R-15). */
export interface DayPlanService {
  getDay(access: Access, id: bigint, date: string): Promise<RouteDay>;
  /** Los pasajeros que viajan ese día en el recorrido, sin los que no viajan (RN-41). */
  ridersOn(scope: CompanyScope, route: RouteRecord, date: string): Promise<bigint[]>;
}

export function createDayPlanService(deps: {
  routes: RouteRepository;
  routeEditor: RouteEditor;
  distances: RouteDistances;
}): DayPlanService {
  const { routes, distances, routeEditor } = deps;

  /** Si ese día pasa por todo el recorrido, valen sus horas (R-06). Si no, se calculan las de ese día. */
  async function minutesAt(route: RouteRecord, points: DayPoint[]): Promise<number[]> {
    const all = inOrder(route.direction, route.stops, route.destinations);
    if (points.length === all.length && points.every((point) => point.id !== null)) {
      return all.map((place) => place.minutesFromDeparture);
    }
    return minutesAlong(await distances.legs(points));
  }

  /** Cómo queda ese día: cada pasajero, solo dentro de sus fechas (R-08), con sus excepciones (RN-41). */
  async function pointsOn(scope: CompanyScope, route: RouteRecord, date: string): Promise<DayPoint[]> {
    const weekday = weekdayOf(date);
    const operates = route.weekdays.includes(weekday);
    const current = route.assignments.filter(
      ({ startDate, endDate }) => operates && (!startDate || startDate <= date) && (!endDate || endDate >= date),
    );
    const travelers = await routes.travelers(
      scope,
      current.map((assignment) => assignment.passenger.id),
    );
    const ids = travelers.map((traveler) => traveler.id);
    return planDay(route, travelers, weekday, await routes.exceptionsOn(scope, ids, route.direction, date));
  }

  return {
    async ridersOn(scope, route, date) {
      const riding = (await pointsOn(scope, route, date)).flatMap((point) => point.passengers);
      return [...new Set(riding.filter((one) => !one.absent).map((one) => one.id))];
    },

    async getDay(access, id, date) {
      const route = await routeEditor.find(access, id);
      const operates = route.weekdays.includes(weekdayOf(date));
      const points = await pointsOn(companyScopeOf(access), route, date);
      const minutes = await minutesAt(route, points);
      return {
        date,
        operates,
        departureTime: route.departureTime,
        points: points.map(({ id: pointId, passengers: there, ...point }, index) => {
          return {
            ...point,
            id: pointId?.toString() ?? null,
            estimatedTime: addMinutes(route.departureTime, minutes[index]!),
            passengers: there.map((passenger) => ({ ...person(passenger), absent: passenger.absent })),
          };
        }),
        occupancy: occupancyOf(route, peakOf(points)),
      };
    },
  };
}
