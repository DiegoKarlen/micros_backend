import type {
  AssignPassengersRequest,
  RouteAssignmentList,
  RouteDetail,
  UpdateAssignmentRequest,
} from '@micros/shared';
import type { Clock } from '../lib/clock';
import { AppError, notFound } from '../lib/errors';
import { addressesOn } from '../lib/route-plan';
import type { CompanyScope } from '../repositories/company-scope';
import type { PassengerRepository } from '../repositories/passenger.repository';
import type { AssignmentRecord, RouteRecord, RouteRepository } from '../repositories/route.repository';
import type { Tx } from '../repositories/transaction';
import { companyScopeOf, type Access } from './permission.service';
import { invalid, person, routeMessages, type RouteEditor } from './route-editor';

/** RouteAssignmentService (doc 8, módulo 11): qué pasajeros van en cada recorrido, y desde y hasta cuándo (R-08). */
export interface RouteAssignmentService {
  listPassengers(access: Access, id: bigint): Promise<RouteAssignmentList>;
  /** Suma pasajeros listos para asignar (RN-22). Si alguno no se puede, no suma ninguno. */
  assignPassengers(access: Access, id: bigint, input: AssignPassengersRequest): Promise<RouteDetail>;
  updateAssignment(
    access: Access,
    id: bigint,
    passengerId: bigint,
    input: UpdateAssignmentRequest,
  ): Promise<RouteDetail>;
  removePassenger(access: Access, id: bigint, passengerId: bigint): Promise<RouteDetail>;
}

type Dates = Pick<AssignmentRecord, 'startDate' | 'endDate'>;

const loggedAssignment = (routeId: bigint, { startDate, endDate }: Dates) => ({
  routeId: routeId.toString(),
  startDate,
  endDate,
});

const assignmentOf = (route: RouteRecord, passengerId: bigint) =>
  route.assignments.find((assignment) => assignment.passenger.id === passengerId);

export function createRouteAssignmentService(deps: {
  routes: RouteRepository;
  routeEditor: RouteEditor;
  passengers: PassengerRepository;
  clock: Clock;
}): RouteAssignmentService {
  const { routes, passengers, clock } = deps;
  const { find, edit, record, todayIn } = deps.routeEditor;

  /** Por qué no se puede sumar cada pasajero, si alguno no se puede (RN-22, R-04). */
  async function checkAssignable(scope: CompanyScope, route: RouteRecord, ids: bigint[], tx: Tx) {
    const ready = await routes.travelers(scope, ids, tx);
    const unknown: Record<string, string> = {};
    const refused: Record<string, string> = {};
    for (const [index, id] of ids.entries()) {
      const traveler = ready.find((one) => one.id === id);
      if (traveler) {
        if (addressesOn(route, traveler).length === 0) refused[`passengerIds.${index}`] = routeMessages.doesNotRide;
      } else if (await passengers.findById(scope, id, tx)) refused[`passengerIds.${index}`] = routeMessages.notReady;
      else unknown[`passengerIds.${index}`] = routeMessages.passenger;
    }
    if (Object.keys(unknown).length > 0) throw invalid(unknown);
    if (Object.keys(refused).length > 0) {
      throw new AppError(409, 'PASSENGER_NOT_ASSIGNABLE', routeMessages.notAssignable, refused);
    }
  }

  async function changeDates(access: Access, route: RouteRecord, before: AssignmentRecord, after: Dates, tx: Tx) {
    await routes.setAssignmentDates(companyScopeOf(access), before.id, after, tx);
    const entry = { before: loggedAssignment(route.id, before), after: loggedAssignment(route.id, after) };
    await record(access, before.id, { action: 'UPDATE', ...entry }, tx, before.passenger.id);
  }

  return {
    async listPassengers(access, id) {
      const { assignments } = await find(access, id);
      const data = assignments.map(({ passenger, startDate, endDate }) => ({
        passenger: person(passenger),
        startDate,
        endDate,
      }));
      return { data, total: data.length };
    },

    assignPassengers(access, id, { passengerIds, startDate, endDate }) {
      const scope = companyScopeOf(access);
      const ids = passengerIds.map(BigInt);
      return edit(access, id, async (route, tx, copy) => {
        // En la vuelta, solo quienes viajan en ella (R-05).
        if (!copy) await checkAssignable(scope, route, ids, tx);
        const riders = (await routes.travelers(scope, ids, tx)).filter((one) => addressesOn(route, one).length > 0);
        const today = await todayIn(scope);
        for (const { id: passengerId } of riders) {
          const current = assignmentOf(route, passengerId);
          if (current) {
            // Quien ya está sigue como estaba; si sus fechas terminaron, vuelve con las nuevas.
            if (current.endDate && current.endDate < today) {
              await changeDates(access, route, current, { startDate, endDate }, tx);
            }
            continue;
          }
          const data = { passengerId, startDate, endDate, createdBy: access.userId };
          const assignmentId = await routes.assign(scope, route.id, data, clock(), tx);
          const after = loggedAssignment(route.id, data);
          await record(access, assignmentId, { action: 'CREATE', after }, tx, passengerId);
        }
      });
    },

    updateAssignment(access, id, passengerId, input) {
      return edit(access, id, async (route, tx, copy) => {
        const assignment = assignmentOf(route, passengerId);
        if (!assignment) {
          // Puede no estar en la vuelta.
          if (copy) return;
          throw notFound();
        }
        const { startDate = assignment.startDate, endDate = assignment.endDate } = input;
        // Sin «hasta», no termina.
        if ((startDate ?? '') > (endDate ?? '9999-12-31')) throw invalid({ endDate: routeMessages.dates });
        await changeDates(access, route, assignment, { startDate, endDate }, tx);
      });
    },

    removePassenger(access, id, passengerId) {
      const scope = companyScopeOf(access);
      return edit(access, id, async (route, tx, copy) => {
        const assignment = assignmentOf(route, passengerId);
        if (!assignment) {
          if (copy) return;
          throw notFound();
        }
        await routes.unassign(scope, passengerId, route.id, clock(), tx);
        const before = { ...loggedAssignment(route.id, assignment), active: true };
        const entry = { action: 'DEACTIVATE' as const, before, after: { ...before, active: false } };
        await record(access, assignment.id, entry, tx, passengerId);
      });
    },
  };
}
