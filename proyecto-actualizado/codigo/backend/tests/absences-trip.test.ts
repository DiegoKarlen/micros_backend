import type { Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { absenceServiceMessages } from '../src/services/absence.service';
import { liveTrip } from './helpers/live-trip';

const TODAY = '2026-12-16';
const TOMORROW = '2026-12-17';

/**
 * Un viaje en curso (ver liveTrip): en la ida, las casas A (Ana), B (Leo) y C (Sol), y después la
 * escuela y el club; en la vuelta, el club, la escuela y las casas. La mamá de cada uno avisa.
 */
async function absenceTrip(direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND') {
  const world = await liveTrip(direction);
  const passengerOf = (name: string) =>
    world.memory.passengers.find((one) => one.firstName === name && one.companyId === world.company.id)!.id;
  const mothers = new Map<string, ReturnType<typeof world.as>>();
  const motherOf = async (name: string) => {
    if (!mothers.has(name)) {
      const user = await world.userWith(['GUARDIAN']);
      for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
      world.memory.addFamily(user.userId, passengerOf(name), 'GUARDIAN');
      mothers.set(name, world.as(user));
    }
    return mothers.get(name)!;
  };
  const path = (name: string) => `/passengers/${passengerOf(name)}/absences`;
  const notify = async (name: string, body: object) => (await motherOf(name)).post(path(name), body);
  const cancel = async (name: string, id: string) => (await motherOf(name)).delete(`${path(name)}/${id}`);
  const saved = async (name: string) =>
    (await (await motherOf(name)).get(path(name))).body.absences.map(
      ({ startDate, endDate, direction: way }: Record<string, string>) => ({ startDate, endDate, direction: way }),
    );
  /** El estado de cada uno, como lo ve el conductor ahora. */
  const states = async () => {
    const trip: Trip = (await world.driverClient.get(`/trips/${world.trip().id}`)).body;
    return Object.fromEntries(trip.passengers.map((one) => [one.passenger.firstName, one.status]));
  };
  return { ...world, notify, cancel, saved, states };
}

const tooLate = { code: 'ABSENCE_TOO_LATE', message: absenceServiceMessages.tooLate };

describe('ausencias con el viaje en curso (RN-46)', () => {
  it('[RN-46] [F-11] before the stop before hers, today she does not ride; «Sí viaja» puts her back', async () => {
    const world = await absenceTrip();
    const response = await world.notify('Leo', { startDate: TODAY, direction: 'BOTH' });
    expect(response.status).toBe(201);
    expect(response.body.notice).toBeNull();
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'NOT_RIDING', Sol: 'PENDING' });
    expect((await world.cancel('Leo', response.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
    expect(await world.saved('Leo')).toEqual([]);
  });

  it('[RN-46] once the stop before hers is done, today only is too late; a range keeps the other days', async () => {
    const world = await absenceTrip();
    await world.mark([['Ana', 'BOARDED', 1]]);
    expect((await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' })).body.error).toEqual(tooLate);
    expect(await world.saved('Leo')).toEqual([]);
    // Ana ya subió: a la parada siguiente, la de Sol, todavía se llega a tiempo.
    expect((await world.notify('Sol', { startDate: TODAY, direction: 'OUTBOUND' })).status).toBe(201);

    const range = await world.notify('Leo', { startDate: TODAY, endDate: TOMORROW, direction: 'BOTH' });
    expect(range.status).toBe(201);
    expect(range.body.notice).toBe(absenceServiceMessages.lateToday);
    expect(await world.states()).toEqual({ Ana: 'BOARDED', Leo: 'PENDING', Sol: 'NOT_RIDING' });
    expect(await world.saved('Leo')).toEqual([{ startDate: TODAY, endDate: TOMORROW, direction: 'BOTH' }]);
  });

  it('[RN-46] a «no estaba» at the stop before also closes it, and the first stop closes when the trip starts', async () => {
    const world = await absenceTrip();
    expect((await world.notify('Ana', { startDate: TODAY, direction: 'OUTBOUND' })).body.error).toEqual(tooLate);
    await world.mark([['Leo', 'NO_SHOW', 1]]);
    expect((await world.notify('Sol', { startDate: TODAY, direction: 'OUTBOUND' })).body.error).toEqual(tooLate);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'NO_SHOW', Sol: 'PENDING' });
  });

  it('[RN-46] what the driver already marked does not change', async () => {
    const world = await absenceTrip();
    await world.mark([['Leo', 'BOARDED', 1]]);
    const response = await world.notify('Leo', { startDate: TODAY, endDate: TOMORROW, direction: 'OUTBOUND' });
    expect(response.body.notice).toBe(absenceServiceMessages.lateToday);
    expect((await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' })).body.error).toEqual(tooLate);
    // Cancelar el rango tampoco lo cambia: ya está marcado.
    expect((await world.cancel('Leo', response.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'BOARDED', Sol: 'PENDING' });
  });

  it('[RN-46] on the way back she gets on at her destination: open until the stop before it is left', async () => {
    const world = await absenceTrip('RETURN');
    // Sol sube en el club, la primera parada: para ella ya es tarde.
    expect((await world.notify('Sol', { startDate: TODAY, direction: 'RETURN' })).body.error).toEqual(tooLate);
    // Llegar al club no alcanza: hasta que sale, Ana todavía puede avisar.
    await world.action('arrive', 'Club');
    expect((await world.notify('Ana', { startDate: TODAY, direction: 'RETURN' })).status).toBe(201);
    await world.mark([['Sol', 'BOARDED', 2]]);
    await world.action('depart', 'Club');
    expect((await world.notify('Leo', { startDate: TODAY, direction: 'RETURN' })).body.error).toEqual(tooLate);
    // Todo el día: la ida de hoy no tiene viaje, así que vale para ella; la vuelta queda al conductor.
    const both = await world.notify('Leo', { startDate: TODAY, direction: 'BOTH' });
    expect(both.body.notice).toBe(absenceServiceMessages.lateToday);
    expect(await world.states()).toEqual({ Ana: 'NOT_RIDING', Leo: 'PENDING', Sol: 'BOARDED' });
  });

  it('[RN-46] only the trips of its direction, and another absence of today keeps her out', async () => {
    const world = await absenceTrip();
    const back = await world.notify('Leo', { startDate: TODAY, direction: 'RETURN' });
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
    const outbound = await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' });
    const both = await world.notify('Leo', { startDate: TODAY, endDate: TOMORROW, direction: 'BOTH' });
    expect(both.body.notice).toBeNull();
    expect((await world.cancel('Leo', both.body.id)).status).toBe(204);
    expect((await world.cancel('Leo', back.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'NOT_RIDING', Sol: 'PENDING' });
    expect((await world.cancel('Leo', outbound.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
  });

  it('[RN-46] after the stop before, «Sí viaja» for today is too late and keeps the absence', async () => {
    const world = await absenceTrip();
    const today = await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' });
    const range = await world.notify('Leo', { startDate: TODAY, endDate: TOMORROW, direction: 'RETURN' });
    await world.mark([['Ana', 'BOARDED', 1]]);
    expect((await world.cancel('Leo', today.body.id)).body.error).toEqual(tooLate);
    expect(await world.states()).toEqual({ Ana: 'BOARDED', Leo: 'NOT_RIDING', Sol: 'PENDING' });
    // La vuelta todavía no salió: cancelar el rango de la vuelta no tiene nada tarde.
    expect((await world.cancel('Leo', range.body.id)).status).toBe(204);
    expect(await world.saved('Leo')).toEqual([{ startDate: TODAY, endDate: TODAY, direction: 'OUTBOUND' }]);
  });

  it('[RN-46] a trip that already ended or was canceled is too late for today', async () => {
    const world = await absenceTrip();
    await world.client.post(`/trips/${world.trip().id}/cancel`, {});
    expect((await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' })).body.error).toEqual(tooLate);
    const range = await world.notify('Leo', { startDate: TODAY, endDate: TOMORROW, direction: 'OUTBOUND' });
    expect(range.body.notice).toBe(absenceServiceMessages.lateToday);
  });

  it('[RN-46] an absence of another day does not keep her out today', async () => {
    const world = await absenceTrip();
    const later = await world.notify('Leo', { startDate: TOMORROW, direction: 'OUTBOUND' });
    expect(later.body.notice).toBeNull();
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
    const today = await world.notify('Leo', { startDate: TODAY, direction: 'OUTBOUND' });
    expect((await world.cancel('Leo', today.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
    expect((await world.cancel('Leo', later.body.id)).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'PENDING', Leo: 'PENDING', Sol: 'PENDING' });
  });

  it('[RN-46] «Sí viaja» to one that started before today ends it yesterday, even when today is late', async () => {
    const world = await absenceTrip();
    const leo = world.trip().passengers.find((one) => one.passenger.firstName === 'Leo')!.passenger.id;
    world.memory.absences.push({
      id: 4242n,
      passengerId: BigInt(leo),
      direction: 'OUTBOUND',
      from: '2026-12-14',
      to: TODAY,
      source: 'FAMILY',
      createdAt: new Date('2026-12-13T12:00:00Z'),
    });
    // Ya estaba cuando salió el viaje: Leo va «No viaja».
    const trip = world.memory.fullTrips.find((one) => one.id === BigInt(world.trip().id))!;
    trip.passengers.find((one) => one.passenger.id === BigInt(leo))!.status = 'NOT_RIDING';
    await world.mark([['Ana', 'BOARDED', 1]]);
    expect((await world.cancel('Leo', '4242')).status).toBe(204);
    expect(await world.states()).toEqual({ Ana: 'BOARDED', Leo: 'NOT_RIDING', Sol: 'PENDING' });
    expect(await world.saved('Leo')).toEqual([]);
    expect(world.memory.absences.find((one) => one.id === 4242n)!.to).toBe('2026-12-15');
  });
});
