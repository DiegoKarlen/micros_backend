import type { MarkStatus, Trip, TripMarksRequest, TripMarksResult, TripStopActionRequest } from '@micros/shared';
import { AppError, notFound } from '../lib/errors';
import type { Transactions } from '../repositories/transaction';
import type {
  MarkRecord,
  NewMark,
  PassengerStatusChange,
  TripPassengerRecord,
  TripRecord,
  TripRepository,
} from '../repositories/trip.repository';
import { companyScopeOf, type Access } from './permission.service';
import { lockInProgress, toTripDto } from './trip-access';
import type { LiveTripService } from './live-trip.service';
import type { MarkNotice, TripNotices } from './trip-notices';

export const markMessages = {
  notInTrip: 'Ese pasajero no está en este viaje.',
  dropOffOutbound: 'En la ida, los pasajeros bajan con «Llegué a» en su destino.',
  alreadyArrived: 'Ese pasajero ya llegó a su destino.',
  alreadyDeparted: 'El micro ya salió del destino de ese pasajero.',
  notOnBoard: 'Solo puede bajar un pasajero que subió.',
  correctsOther: 'La marca que querés corregir no es de este pasajero.',
  notDestination: 'Esa parada no es un destino.',
  arriveOnReturn: 'En la vuelta se usa «Salí de», no «Llegué a».',
  departOnOutbound: 'En la ida se usa «Llegué a», no «Salí de».',
  unmarked: (names: string[]) => `Antes de salir, marcá a ${names.join(', ')}.`,
};

/** MarkService (doc 8, módulo 12): Subió, No está y Bajó; «Llegué a» y «Salí de» (V-05 a V-08, V-18). */
export interface MarkService {
  /** Un lote de marcas, también las de la cola sin señal (V-13). Las que no valen vuelven en `rejected`. */
  mark(access: Access, tripId: bigint, input: TripMarksRequest): Promise<TripMarksResult>;
  arrive(access: Access, tripId: bigint, stopId: bigint, input: TripStopActionRequest): Promise<Trip>;
  depart(access: Access, tripId: bigint, stopId: bigint, input: TripStopActionRequest): Promise<Trip>;
}

type Rejection = { code: string; message: string };

/**
 * Qué marca vale para un pasajero según el sentido y dónde está (RN-47). En la ida, en la casa:
 * Subió o No está, hasta que llega al destino. En la vuelta, en el destino: Subió o No está, hasta
 * «Salí de»; en la casa, Bajó, solo si subió.
 */
export function refusalOf(trip: TripRecord, passenger: TripPassengerRecord, status: MarkStatus): Rejection | null {
  if (trip.direction === 'OUTBOUND') {
    if (status === 'DROPPED_OFF') return { code: 'WRONG_MARK', message: markMessages.dropOffOutbound };
    if (passenger.status === 'DROPPED_OFF') return { code: 'ALREADY_ARRIVED', message: markMessages.alreadyArrived };
    return null;
  }
  if (status === 'DROPPED_OFF') {
    const onBoard = passenger.status === 'BOARDED' || passenger.status === 'DROPPED_OFF';
    return onBoard ? null : { code: 'NOT_ON_BOARD', message: markMessages.notOnBoard };
  }
  const destination = trip.stops.find((stop) => stop.id === passenger.destinationStopId)!;
  if (destination.departedAt || passenger.status === 'DROPPED_OFF') {
    return { code: 'ALREADY_DEPARTED', message: markMessages.alreadyDeparted };
  }
  return null;
}

export function createMarkService(deps: {
  trips: TripRepository;
  transactions: Transactions;
  tripNotices: TripNotices;
  live: LiveTripService;
  clock: () => Date;
}): MarkService {
  const { trips, transactions, tripNotices, live, clock } = deps;
  // Lo que se puede corregir: después de Bajó (o de bajar en el destino) no vale otra marca.
  const marked = (status: TripPassengerRecord['status']): status is MarkStatus =>
    status === 'BOARDED' || status === 'NO_SHOW';

  /** Un destino del viaje, si el sentido es el que corresponde. */
  function destinationOf(trip: TripRecord, stopId: bigint, direction: TripRecord['direction'], wrong: string) {
    const stop = trip.stops.find((one) => one.id === stopId);
    if (!stop) throw notFound();
    if (stop.type !== 'DESTINATION') throw new AppError(409, 'NOT_A_DESTINATION', markMessages.notDestination);
    if (trip.direction !== direction) throw new AppError(409, 'WRONG_DIRECTION', wrong);
    return stop;
  }

  const reread = async (access: Access, tripId: bigint) =>
    toTripDto((await trips.findById(companyScopeOf(access), tripId))!);

  return {
    async mark(access, tripId, { marks }) {
      const scope = companyScopeOf(access);
      const rejected: TripMarksResult['rejected'] = [];
      const notices: MarkNotice[] = [];
      const trip = await transactions.run(async (tx) => {
        const trip = await lockInProgress(trips, access, tripId, tx);
        const before = new Map(trip.passengers.map((one) => [one.id, one.status]));
        const corrected = new Set<bigint>();
        /** El último estado de cada pasajero que cambió en este lote. */
        const finals = new Map<bigint, MarkStatus>();
        const saved: MarkRecord[] = await trips.marks(scope, tripId, tx);
        const known = new Set(saved.map((mark) => mark.clientId));
        const latest = new Map<bigint, Date>();
        for (const mark of saved) latest.set(mark.tripPassengerId, mark.capturedAt);
        const added: NewMark[] = [];
        const changed = new Map<bigint, PassengerStatusChange>();
        // En el orden en que se marcaron, aunque lleguen mezcladas de la cola (V-13).
        const ordered = [...marks].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));
        for (const input of ordered) {
          // La misma marca dos veces (la cola la reenvió) se guarda una sola vez (V-07).
          if (known.has(input.clientId)) continue;
          const reject = (rejection: Rejection) => rejected.push({ clientId: input.clientId, ...rejection });
          const passenger = trip.passengers.find((one) => one.id.toString() === input.tripPassengerId);
          if (!passenger) {
            reject({ code: 'PASSENGER_NOT_IN_TRIP', message: markMessages.notInTrip });
            continue;
          }
          const corrects = input.correctsMarkId === undefined ? null : BigInt(input.correctsMarkId);
          // Se corrige una marca ya guardada de ese mismo pasajero (V-06).
          if (
            corrects !== null &&
            !saved.some((mark) => mark.id === corrects && mark.tripPassengerId === passenger.id)
          ) {
            reject({ code: 'MARK_NOT_FOUND', message: markMessages.correctsOther });
            continue;
          }
          const capturedAt = new Date(input.capturedAt);
          // Una marca más vieja que la última de ese pasajero queda en el historial, pero no cambia su estado.
          const current = !(capturedAt < (latest.get(passenger.id) ?? capturedAt));
          if (current) {
            const refusal = refusalOf(trip, passenger, input.status);
            if (refusal) {
              reject(refusal);
              continue;
            }
            passenger.status = input.status;
            if (corrects !== null) corrected.add(passenger.id);
            finals.set(passenger.id, input.status);
            changed.set(passenger.id, { id: passenger.id, status: input.status });
            latest.set(passenger.id, capturedAt);
          }
          known.add(input.clientId);
          added.push({
            tripPassengerId: passenger.id,
            status: input.status,
            clientId: input.clientId,
            capturedAt,
            correctsMarkId: corrects,
            receivedAt: clock(),
            userId: access.userId,
          });
        }
        if (added.length > 0) await trips.saveMarks(scope, tripId, added, [...changed.values()], tx);
        // Un aviso por pasajero con su último estado; repetir el mismo no vuelve a avisar (V-07).
        for (const [id, status] of finals) {
          const previous = before.get(id)!;
          if (previous === status) continue;
          const passenger = trip.passengers.find((one) => one.id === id)!;
          notices.push({ passenger, status, corrects: corrected.has(id) && marked(previous) ? previous : null });
        }
        return trip;
      });
      await tripNotices.marked(scope, trip, notices);
      // En vivo, solo si a alguien le cambió el estado.
      if (notices.length > 0) await live.tripChanged(scope, tripId);
      return { trip: await reread(access, tripId), rejected };
    },

    async arrive(access, tripId, stopId, { capturedAt }) {
      const scope = companyScopeOf(access);
      const done = await transactions.run(async (tx) => {
        const trip = await lockInProgress(trips, access, tripId, tx);
        const stop = destinationOf(trip, stopId, 'OUTBOUND', markMessages.arriveOnReturn);
        // Repetirlo no cambia nada ni vuelve a avisar (V-07).
        if (stop.arrivedAt) return null;
        // Bajan en el destino todos los que subieron con ese destino; los demás siguen igual (RN-43).
        const dropped = trip.passengers.filter((one) => one.destinationStopId === stopId && one.status === 'BOARDED');
        const arrivedAt = capturedAt ? new Date(capturedAt) : clock();
        const changes = dropped.map((one) => ({ id: one.id, status: 'DROPPED_OFF' as const }));
        await trips.updateStop(scope, tripId, stopId, { arrivedAt }, changes, tx);
        return { trip, stop, dropped };
      });
      // Solo a las familias de los de ese destino (N-06).
      if (done) {
        await tripNotices.arrived(scope, done.trip, done.stop, done.dropped);
        await live.tripChanged(scope, tripId);
      }
      return reread(access, tripId);
    },

    async depart(access, tripId, stopId, { capturedAt }) {
      const scope = companyScopeOf(access);
      const done = await transactions.run(async (tx) => {
        const trip = await lockInProgress(trips, access, tripId, tx);
        const stop = destinationOf(trip, stopId, 'RETURN', markMessages.departOnOutbound);
        if (stop.departedAt) return null;
        // Se sale recién cuando todos los de ese destino tienen marca (V-18, RN-47).
        const unmarked = trip.passengers.filter((one) => one.destinationStopId === stopId && one.status === 'PENDING');
        if (unmarked.length > 0) {
          const names = unmarked.map((one) => one.passenger.firstName);
          throw new AppError(409, 'PASSENGERS_UNMARKED', markMessages.unmarked(names));
        }
        const departedAt = capturedAt ? new Date(capturedAt) : clock();
        await trips.updateStop(scope, tripId, stopId, { departedAt }, [], tx);
        return { trip, stop };
      });
      // A las familias de los que subieron ahí (N-15).
      if (done) {
        const { trip, stop } = done;
        const boarded = trip.passengers.filter((one) => one.destinationStopId === stopId && one.status === 'BOARDED');
        await tripNotices.departed(scope, trip, stop, boarded);
        await live.tripChanged(scope, tripId);
      }
      return reread(access, tripId);
    },
  };
}
