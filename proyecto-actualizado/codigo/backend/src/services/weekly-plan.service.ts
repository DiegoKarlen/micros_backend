import type { SetWeeklyPlanRequest, WeeklyPlan } from '@micros/shared';
import { AppError, messages } from '../lib/errors';
import type { AddressRepository } from '../repositories/address.repository';
import type { DestinationRepository } from '../repositories/destination.repository';
import type { RouteRepository } from '../repositories/route.repository';
import type { NewWeeklyPlanEntry, WeeklyPlanEntry, WeeklyPlanRepository } from '../repositories/weekly-plan.repository';
import type { ChangeLogService } from './change-log.service';
import { passengerInactive, type FamilyAccess } from './family-access';
import { companyScopeOf, type Access } from './permission.service';
import type { RouteStops } from './route-stops';

export const weeklyPlanMessages = {
  address: 'Elegí un domicilio de la familia que la empresa ya haya aceptado.',
  destination: 'Elegí un destino activo de la empresa.',
} as const;

/** WeeklyPlanService (doc 8, módulo 9): qué domicilio y destino usa cada día y sentido (R-09, RN-24). */
export interface WeeklyPlanService {
  get(access: Access, passengerId: bigint): Promise<WeeklyPlan>;
  /** Lo carga o lo reemplaza entero (R-09, F-16, E-13). */
  replace(access: Access, passengerId: bigint, input: SetWeeklyPlanRequest): Promise<WeeklyPlan>;
}

const toDto = (entries: WeeklyPlanEntry[]): WeeklyPlan => ({
  entries: entries.map(({ address, destination, ...entry }) => ({
    ...entry,
    address: { ...address, id: address.id.toString() },
    destination: { ...destination, id: destination.id.toString() },
  })),
});

/** Lo que se guarda en el registro de cambios: cada día, con sus ids. */
const logged = (entries: WeeklyPlanEntry[]) => ({
  entries: entries.map(({ weekday, direction, address, destination }) => ({
    weekday,
    direction,
    addressId: address.id.toString(),
    destinationId: destination.id.toString(),
  })),
});

export function createWeeklyPlanService(deps: {
  weeklyPlans: WeeklyPlanRepository;
  addresses: AddressRepository;
  destinations: DestinationRepository;
  familyAccess: FamilyAccess;
  routes: RouteRepository;
  routeStops: RouteStops;
  changeLog: ChangeLogService;
}): WeeklyPlanService {
  const { weeklyPlans, addresses, destinations, familyAccess, routes, routeStops, changeLog } = deps;

  return {
    async get(access, passengerId) {
      await familyAccess.guarded(access, passengerId);
      return toDto(await weeklyPlans.list(companyScopeOf(access), passengerId));
    },

    async replace(access, passengerId, input) {
      const scope = companyScopeOf(access);
      const passenger = await familyAccess.guarded(access, passengerId);
      if (passenger.status === 'INACTIVE') throw passengerInactive();
      const saved = await routeStops.keepingTimes(scope, async (tx) => {
        const familyAddresses = await addresses.listByFamily(scope, passenger.familyId, tx);
        const usable = new Set(familyAddresses.filter((one) => one.status === 'ACCEPTED').map((one) => one.id));
        const fields: Record<string, string> = {};
        const entries: NewWeeklyPlanEntry[] = [];
        for (const [index, { weekday, direction, ...ids }] of input.entries.entries()) {
          const addressId = BigInt(ids.addressId);
          if (!usable.has(addressId)) fields[`entries.${index}.addressId`] = weeklyPlanMessages.address;
          // Sin destino vale el del pasajero, que puede seguir usando aunque se haya desactivado (18/12).
          const destinationId = ids.destinationId === undefined ? passenger.destination.id : BigInt(ids.destinationId);
          if (destinationId !== passenger.destination.id) {
            const destination = await destinations.findById(scope, destinationId, tx);
            if (!destination?.active) fields[`entries.${index}.destinationId`] = weeklyPlanMessages.destination;
          }
          entries.push({ weekday, direction, addressId, destinationId });
        }
        if (Object.keys(fields).length > 0) {
          throw new AppError(400, 'VALIDATION_ERROR', messages.validation, fields);
        }
        const before = await weeklyPlans.list(scope, passengerId, tx);
        await weeklyPlans.replace(scope, passengerId, entries, tx);
        const after = await weeklyPlans.list(scope, passengerId, tx);
        await changeLog.record(
          {
            companyId: scope.companyId,
            userId: access.userId,
            entity: 'weekly_plan',
            // El plan son varias filas que se reemplazan: se identifica por su pasajero.
            entityId: passengerId,
            passengerId,
            action: 'UPDATE',
            before: logged(before),
            after: logged(after),
          },
          tx,
        );
        // Sus paradas salen del plan: se acomodan al nuevo (R-02, R-15).
        const moved = await routeStops.arrange(scope, await routes.idsOfPassengers(scope, [passengerId], tx), tx);
        return { result: after, moved };
      });
      return toDto(saved);
    },
  };
}
