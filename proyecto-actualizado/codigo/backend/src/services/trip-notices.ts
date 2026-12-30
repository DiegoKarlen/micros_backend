import type { MarkStatus, NotificationType } from '@micros/shared';
import type { CompanyScope } from '../repositories/company-scope';
import type { FamilyMemberRepository } from '../repositories/family-member.repository';
import type { NotificationRepository } from '../repositories/notification.repository';
import type { TripPassengerRecord, TripRecord, TripStopRecord } from '../repositories/trip.repository';
import type { NotificationService } from './notification.service';

/** Lo que dice cada aviso del viaje, con palabras de pantalla (doc 6, «Avisos automáticos del viaje»). */
export const tripNoticeTexts = {
  departed: 'Salió el micro',
  boarded: (name: string) => `${name} subió`,
  noShow: (name: string) => `${name} no estaba en la parada`,
  droppedOff: (name: string, home: string) => `${name} bajó en ${home}`,
  arrived: (name: string, destination: string) => `${name} llegó a ${destination}`,
  leftDestination: (destination: string, name: string) => `Salió de ${destination} con ${name}`,
  correction: (text: string) => `Corrección: ${text}`,
  boardedAfterAll: (name: string) => `${name} sí subió`,
};

const typeOf: Record<MarkStatus, NotificationType> = {
  BOARDED: 'BOARDED',
  NO_SHOW: 'NO_SHOW',
  DROPPED_OFF: 'DROPPED_OFF',
};

/** Un cambio de estado de un pasajero que su familia tiene que saber. */
export interface MarkNotice {
  passenger: TripPassengerRecord;
  status: MarkStatus;
  /** El estado que corrige, si la familia ya tuvo aviso de él (N-16). */
  corrects: MarkStatus | null;
}

/**
 * Los avisos del viaje a las familias (N-01, N-03 a N-06, N-15, N-16). Les llegan a los responsables y
 * autorizados activos de cada pasajero, uno por pasajero. Se mandan después de la transacción de la acción.
 */
export interface TripNotices {
  started(scope: CompanyScope, trip: TripRecord): Promise<void>;
  marked(scope: CompanyScope, trip: TripRecord, changes: MarkNotice[]): Promise<void>;
  arrived(
    scope: CompanyScope,
    trip: TripRecord,
    stop: TripStopRecord,
    passengers: TripPassengerRecord[],
  ): Promise<void>;
  departed(
    scope: CompanyScope,
    trip: TripRecord,
    stop: TripStopRecord,
    passengers: TripPassengerRecord[],
  ): Promise<void>;
}

export function createTripNotices(deps: {
  familyMembers: FamilyMemberRepository;
  notifications: NotificationRepository;
  notifier: NotificationService;
  clock: () => Date;
}): TripNotices {
  const { familyMembers, notifications, notifier, clock } = deps;

  async function send(
    scope: CompanyScope,
    trip: TripRecord,
    items: { passenger: TripPassengerRecord; type: NotificationType; title: string }[],
  ) {
    if (items.length === 0) return;
    const family = await familyMembers.listActive(
      scope,
      items.map((item) => item.passenger.passenger.id),
    );
    for (const { passenger, type, title } of items) {
      const passengerId = passenger.passenger.id;
      await notifier.notify(scope, {
        type,
        userIds: family.filter((one) => one.passengerId === passengerId).map((one) => one.userId),
        title,
        body: trip.route.name,
        passengerId,
        tripId: trip.id,
        data: { tripId: trip.id.toString(), passengerId: passengerId.toString() },
      });
    }
  }

  const homeOf = (trip: TripRecord, passenger: TripPassengerRecord) =>
    trip.stops.find((stop) => stop.id === passenger.homeStopId)!.addressLine;

  function textOf(trip: TripRecord, passenger: TripPassengerRecord, status: MarkStatus, correction: boolean) {
    const name = passenger.passenger.firstName;
    if (status === 'BOARDED') return correction ? tripNoticeTexts.boardedAfterAll(name) : tripNoticeTexts.boarded(name);
    if (status === 'NO_SHOW') return tripNoticeTexts.noShow(name);
    return tripNoticeTexts.droppedOff(name, homeOf(trip, passenger));
  }

  return {
    async started(scope, trip) {
      // En la vuelta la salida se avisa por destino, con «Salí de» (N-15).
      if (trip.direction !== 'OUTBOUND') return;
      const riding = trip.passengers.filter((one) => one.status === 'PENDING');
      await send(
        scope,
        trip,
        riding.map((passenger) => ({ passenger, type: 'DEPARTED' as const, title: tripNoticeTexts.departed })),
      );
    },

    async marked(scope, trip, changes) {
      const now = clock();
      for (const { passenger, corrects } of changes) {
        if (corrects === null) continue;
        // El aviso equivocado (o la corrección anterior) se retira de la bandeja (N-16).
        const types = [typeOf[corrects], 'CORRECTION' as const];
        await notifications.withdraw(scope, { tripId: trip.id, passengerId: passenger.passenger.id, types }, now);
      }
      await send(
        scope,
        trip,
        changes.map(({ passenger, status, corrects }) => {
          const text = textOf(trip, passenger, status, corrects !== null);
          return corrects !== null
            ? { passenger, type: 'CORRECTION' as const, title: tripNoticeTexts.correction(text) }
            : { passenger, type: typeOf[status], title: text };
        }),
      );
    },

    async arrived(scope, trip, stop, passengers) {
      await send(
        scope,
        trip,
        passengers.map((passenger) => ({
          passenger,
          type: 'ARRIVED_AT_DESTINATION' as const,
          title: tripNoticeTexts.arrived(passenger.passenger.firstName, stop.name),
        })),
      );
    },

    async departed(scope, trip, stop, passengers) {
      await send(
        scope,
        trip,
        passengers.map((passenger) => ({
          passenger,
          type: 'LEFT_DESTINATION' as const,
          title: tripNoticeTexts.leftDestination(stop.name, passenger.passenger.firstName),
        })),
      );
    },
  };
}
