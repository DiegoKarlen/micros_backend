import { dateInZone, weekdayOf, zonedDateTime } from '../lib/dates';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { MessageRepository } from '../repositories/message.repository';
import type { NotificationRepository } from '../repositories/notification.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { TripRepository } from '../repositories/trip.repository';
import type { DayPlanService } from './day-plan.service';
import type { NotificationService } from './notification.service';
import type { ParameterService } from './parameter.service';

/** Minutos después de la hora de salida para avisar «viene demorado» (RN-52, parámetro). */
export const DELAYED_TRIP_MINUTES = 15;
/** Después de esta hora ya no sirve y molesta: no se avisa (D-53). */
export const DELAYED_WINDOW_MINUTES = 60;

export const delayedTexts = {
  title: (routeName: string) => `El viaje de ${routeName} viene demorado`,
  body: (departureTime: string) => `Todavía no salió. Tenía que salir a las ${departureTime}.`,
};

/**
 * «Viaje demorado» (N-07, RN-52, D-53): cada minuto, para cada recorrido activo que se hace hoy y no
 * empezó `delayed_trip_minutes` después de su hora, avisa una vez a las familias de los chicos que
 * viajan hoy (sin los que no viajan) y a los administradores de la empresa. Solo durante la hora
 * siguiente; si nadie viaja, no avisa.
 */
export interface DelayedTripService {
  check(): Promise<{ notified: number }>;
}

export function createDelayedTripService(deps: {
  routes: RouteRepository;
  trips: TripRepository;
  notifications: NotificationRepository;
  familyMembers: FamilyMemberRepository;
  messages: MessageRepository;
  parameters: ParameterService;
  dayPlans: DayPlanService;
  notifier: NotificationService;
  clock: () => Date;
}): DelayedTripService {
  const { routes, trips, notifications, familyMembers, messages, parameters, dayPlans, notifier, clock } = deps;
  return {
    async check() {
      const now = clock();
      const delay = await parameters.getNonNegativeInteger('delayed_trip_minutes', DELAYED_TRIP_MINUTES);
      let notified = 0;
      for (const departure of await routes.activeDepartures()) {
        const date = dateInZone(now, departure.timeZone);
        if (!departure.weekdays.includes(weekdayOf(date))) continue;
        const due = zonedDateTime(date, departure.departureTime, departure.timeZone).getTime() + delay * 60_000;
        const late = now.getTime() - due;
        if (late < 0 || late >= DELAYED_WINDOW_MINUTES * 60_000) continue;
        const scope = { companyId: departure.companyId };
        const started = await trips.list(scope, { routeId: departure.id, from: date, to: date, page: 1, pageSize: 1 });
        if (started.total > 0) continue;
        if (await notifications.sentForRoute(scope, 'DELAYED', departure.id, date)) continue;
        const route = (await routes.findById(scope, departure.id))!;
        const riders = await dayPlans.ridersOn(scope, route, date);
        if (riders.length === 0) continue;
        const family = await familyMembers.listActive(scope, riders);
        const userIds = [...new Set([...family.map((one) => one.userId), ...(await messages.admins(scope))])];
        await notifier.notify(scope, {
          type: 'DELAYED',
          userIds,
          title: delayedTexts.title(route.name),
          body: delayedTexts.body(route.departureTime),
          data: { routeId: route.id.toString(), date },
        });
        notified += 1;
      }
      return { notified };
    },
  };
}
