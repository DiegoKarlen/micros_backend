import type { Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { markMessages } from '../src/services/mark.service';
import { tripAccessMessages } from '../src/services/trip-access';
import { summary, tripWorld } from './helpers/trips';

const at = (minute: number) => `2026-12-16T12:${String(minute).padStart(2, '0')}:00.000Z`;
let uuid = 0;
const nextId = () => `c0ffee00-0000-4000-8000-${String(++uuid).padStart(12, '0')}`;

/**
 * Un viaje en curso del conductor. Ana y Leo van a la escuela; Sol, al club. En la ida, las casas
 * (A, B, C) y después la escuela y el club; en la vuelta, al revés.
 */
async function liveTrip(direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND') {
  const world = await tripWorld();
  const { client, school, club } = world;
  const outbound = await world.draft({ roundTrip: true, name: 'Escuela' }, [school, club]);
  await client.patch(`/routes/${outbound.id}`, {
    vehicleId: world.vehicle.id.toString(),
    driverId: world.driver.userId.toString(),
  });
  const kids = [world.child('Ana', 'A'), world.child('Leo', 'B'), world.child('Sol', 'C', { destinationId: club.id })];
  await world.assign(
    outbound.id,
    kids.map((one) => one.id),
  );
  const confirmed = await client.post(`/routes/${outbound.id}/confirm`);
  if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
  const routeId = direction === 'OUTBOUND' ? outbound.id : outbound.pairedRouteId!;
  const started = await world.start(routeId);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  let trip: Trip = started.body;
  const driver = world.driverClient;
  const who = (name: string) => trip.passengers.find((one) => one.passenger.firstName === name)!.id;
  const stop = (name: string) => trip.stops.find((one) => one.name === name)!.id;
  /** Manda marcas como [nombre, estado, minuto]; deja el viaje como quedó. */
  async function mark(list: [string, string, number, string?][], as = driver) {
    const response = await as.post(`/trips/${trip.id}/marks`, {
      marks: list.map(([name, status, minute, correctsMarkId]) => ({
        tripPassengerId: who(name),
        status,
        clientId: nextId(),
        capturedAt: at(minute),
        ...(correctsMarkId && { correctsMarkId }),
      })),
    });
    if (response.status === 200) trip = response.body.trip;
    return response;
  }
  const action = async (verb: 'arrive' | 'depart', place: string, body: object = {}) => {
    const response = await driver.post(`/trips/${trip.id}/stops/${stop(place)}/${verb}`, body);
    if (response.status === 200) trip = response.body;
    return response;
  };
  const states = () => summary(trip).passengers;
  const current = () => trip;
  return { ...world, trip: current, who, stop, mark, action, states };
}

describe('marcas del conductor (V-05, V-06, V-07, V-13, RN-42, RN-47)', () => {
  it('[V-05] [RN-47] on the way out, at home: Subió or No está, saved with who marked it and when', async () => {
    const world = await liveTrip();
    const response = await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 2],
    ]);
    expect(response.status).toBe(200);
    expect(response.body.rejected).toEqual([]);
    expect(world.states()).toEqual([
      'Ana Casa A → Escuela BOARDED',
      'Leo Casa B → Escuela NO_SHOW',
      'Sol Casa C → Club PENDING',
    ]);
    expect(world.memory.marks.map(({ id: _id, tripId: _trip, ...mark }) => mark)).toEqual([
      {
        tripPassengerId: BigInt(world.who('Ana')),
        status: 'BOARDED',
        clientId: expect.any(String),
        capturedAt: new Date(at(1)),
        correctsMarkId: null,
        receivedAt: new Date('2026-12-16T12:00:00.000Z'),
        userId: world.driver.userId,
      },
      {
        tripPassengerId: BigInt(world.who('Leo')),
        status: 'NO_SHOW',
        clientId: expect.any(String),
        capturedAt: new Date(at(2)),
        correctsMarkId: null,
        receivedAt: new Date('2026-12-16T12:00:00.000Z'),
        userId: world.driver.userId,
      },
    ]);
    expect((await world.driverClient.get(`/trips/${world.trip().id}`)).body).toEqual(world.trip());
  });

  it('[V-05] [RN-47] on the way out there is no Bajó: they get off with «Llegué a»', async () => {
    const world = await liveTrip();
    const response = await world.mark([['Ana', 'DROPPED_OFF', 1]]);
    expect(response.body.rejected).toEqual([
      { clientId: expect.any(String), code: 'WRONG_MARK', message: markMessages.dropOffOutbound },
    ]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela PENDING');
    expect(world.memory.marks).toEqual([]);
  });

  it('[RN-46] whoever had said they do not ride can still be marked at their stop', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    world.absent(route.children[0]!.id);
    const trip: Trip = (await world.start(route.id)).body;
    expect(trip.passengers[0]!.status).toBe('NOT_RIDING');
    const response = await world.driverClient.post(`/trips/${trip.id}/marks`, {
      marks: [{ tripPassengerId: trip.passengers[0]!.id, status: 'BOARDED', clientId: nextId(), capturedAt: at(1) }],
    });
    expect(response.body.trip.passengers[0].status).toBe('BOARDED');
  });

  it('[V-07] [V-13] the same mark twice (the queue resent it) is saved once', async () => {
    const world = await liveTrip();
    const mark = { tripPassengerId: world.who('Ana'), status: 'BOARDED', clientId: nextId(), capturedAt: at(1) };
    const url = `/trips/${world.trip().id}/marks`;
    expect((await world.driverClient.post(url, { marks: [mark, mark] })).body.rejected).toEqual([]);
    expect((await world.driverClient.post(url, { marks: [mark] })).body.rejected).toEqual([]);
    expect(world.memory.marks.map((one) => one.clientId)).toEqual([mark.clientId]);
  });

  it('[V-13] marks from the queue count in the order they were made, even if they arrive mixed', async () => {
    const world = await liveTrip();
    // Llegan juntas y desordenadas: vale la última que se hizo.
    await world.mark([
      ['Ana', 'NO_SHOW', 5],
      ['Ana', 'BOARDED', 1],
    ]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela NO_SHOW');
    // Una más vieja que llega después queda guardada, pero no cambia el estado.
    const late = await world.mark([['Ana', 'BOARDED', 3]]);
    expect(late.body.rejected).toEqual([]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela NO_SHOW');
    expect(world.memory.marks.map((one) => [one.status, one.capturedAt.toISOString()])).toEqual([
      ['BOARDED', at(1)],
      ['NO_SHOW', at(5)],
      ['BOARDED', at(3)],
    ]);
    // A la misma hora que la última, vale la nueva.
    await world.mark([['Ana', 'BOARDED', 5]]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela BOARDED');
  });

  it('[V-06] a mark already made is corrected, and the correction says which one it fixes', async () => {
    const world = await liveTrip();
    await world.mark([
      ['Ana', 'NO_SHOW', 1],
      ['Leo', 'BOARDED', 1],
    ]);
    const [wrong, leos] = world.memory.marks;
    const fixed = await world.mark([['Ana', 'BOARDED', 2, wrong!.id.toString()]]);
    expect(fixed.body.rejected).toEqual([]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela BOARDED');
    expect(world.memory.marks[2]!.correctsMarkId).toBe(wrong!.id);
    // No se corrige la marca de otro pasajero ni una que no existe.
    const others = await world.mark([
      ['Ana', 'NO_SHOW', 3, leos!.id.toString()],
      ['Ana', 'NO_SHOW', 4, '999999'],
    ]);
    expect(others.body.rejected.map((one: { code: string; message: string }) => [one.code, one.message])).toEqual([
      ['MARK_NOT_FOUND', markMessages.correctsOther],
      ['MARK_NOT_FOUND', markMessages.correctsOther],
    ]);
    expect(world.states()[0]).toBe('Ana Casa A → Escuela BOARDED');
  });

  it('[V-05] a passenger who is not in the trip is refused, and the rest of the batch is saved', async () => {
    const world = await liveTrip();
    const clientId = nextId();
    const response = await world.driverClient.post(`/trips/${world.trip().id}/marks`, {
      marks: [
        { tripPassengerId: '999999', status: 'BOARDED', clientId, capturedAt: at(1) },
        { tripPassengerId: world.who('Leo'), status: 'BOARDED', clientId: nextId(), capturedAt: at(2) },
      ],
    });
    expect(response.body.rejected).toEqual([
      { clientId, code: 'PASSENGER_NOT_IN_TRIP', message: markMessages.notInTrip },
    ]);
    expect(summary(response.body.trip).passengers[1]).toBe('Leo Casa B → Escuela BOARDED');
  });

  it('[V-05] [RN-47] on the way back: Subió or No está at the destination until «Salí de», then only Bajó for who got on', async () => {
    const world = await liveTrip('RETURN');
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 1],
    ]);
    expect((await world.action('depart', 'Escuela')).status).toBe(200);
    const after = await world.mark([
      ['Leo', 'BOARDED', 2],
      ['Leo', 'DROPPED_OFF', 3],
      ['Ana', 'DROPPED_OFF', 4],
      ['Ana', 'DROPPED_OFF', 5],
      ['Ana', 'BOARDED', 6],
      ['Sol', 'DROPPED_OFF', 7],
    ]);
    expect(after.body.rejected.map((one: { code: string; message: string }) => [one.code, one.message])).toEqual([
      ['ALREADY_DEPARTED', markMessages.alreadyDeparted],
      ['NOT_ON_BOARD', markMessages.notOnBoard],
      ['ALREADY_DEPARTED', markMessages.alreadyDeparted],
      ['NOT_ON_BOARD', markMessages.notOnBoard],
    ]);
    // En la vuelta, en el orden de las casas: C, B y A.
    expect(world.states()).toEqual([
      'Sol Casa C → Club PENDING',
      'Leo Casa B → Escuela NO_SHOW',
      'Ana Casa A → Escuela DROPPED_OFF',
    ]);
  });

  it('[V-08] [RN-47] on the way out, whoever already arrived cannot be marked again', async () => {
    const world = await liveTrip();
    await world.mark([['Ana', 'BOARDED', 1]]);
    await world.action('arrive', 'Escuela');
    const response = await world.mark([['Ana', 'NO_SHOW', 2]]);
    expect(response.body.rejected).toEqual([
      { clientId: expect.any(String), code: 'ALREADY_ARRIVED', message: markMessages.alreadyArrived },
    ]);
  });

  it('[V-09] [V-10] a finished or canceled trip accepts no more marks', async () => {
    const world = await liveTrip();
    await world.client.post(`/trips/${world.trip().id}/cancel`, {});
    const canceled = await world.mark([['Ana', 'BOARDED', 1]]);
    expect(canceled.status).toBe(409);
    expect(canceled.body.error).toEqual({ code: 'TRIP_CLOSED', message: tripAccessMessages.canceled });

    const other = await liveTrip();
    await other.driverClient.post(`/trips/${other.trip().id}/finish`);
    const finished = await other.mark([['Ana', 'BOARDED', 1]]);
    expect(finished.status).toBe(409);
    expect(finished.body.error).toEqual({ code: 'TRIP_CLOSED', message: tripAccessMessages.finished });
    expect(other.memory.marks).toEqual([]);
  });

  it('[V-05] [RN-08] only the trip’s driver marks: another driver, or an administrator who also drives, gets 404', async () => {
    const world = await liveTrip();
    for (const user of [await world.userWith(['DRIVER']), await world.userWith(['ADMIN', 'DRIVER'])]) {
      const refused = await world.mark([['Ana', 'BOARDED', 1]], world.as(user));
      expect(refused.status).toBe(404);
      expect(refused.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    expect((await world.mark([['Ana', 'BOARDED', 1]], world.client)).status).toBe(403);
  });

  it('[V-05] a batch needs at least one mark, at most 500, each with its phone id and time', async () => {
    const world = await liveTrip();
    const url = `/trips/${world.trip().id}/marks`;
    const empty = await world.driverClient.post(url, { marks: [] });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({ marks: 'Mandá al menos una marca.' });
    const mark = { tripPassengerId: world.who('Ana'), status: 'BOARDED', clientId: nextId(), capturedAt: at(1) };
    const many = await world.driverClient.post(url, { marks: Array.from({ length: 501 }, () => mark) });
    expect(many.body.error.fields).toEqual({ marks: 'Mandá hasta 500 marcas por vez.' });
    const wrong = await world.driverClient.post(url, {
      marks: [{ tripPassengerId: world.who('Ana'), status: 'GONE' }],
    });
    expect(wrong.body.error.fields).toEqual({
      'marks.0.status': 'Elegí Subió, No está o Bajó.',
      'marks.0.clientId': 'Falta el identificador de la marca en el celular.',
      'marks.0.capturedAt': 'Falta cuándo se marcó.',
    });
  });
});

describe('llegué y salí (V-08, V-18, RN-43)', () => {
  it('[V-08] [RN-43] «Llegué a» drops off everyone who got on for that destination; the others stay as they are', async () => {
    const world = await liveTrip();
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Sol', 'BOARDED', 2],
    ]);
    const arrived = await world.action('arrive', 'Escuela', { capturedAt: at(9) });
    expect(arrived.status).toBe(200);
    expect(world.states()).toEqual([
      'Ana Casa A → Escuela DROPPED_OFF',
      'Leo Casa B → Escuela PENDING',
      'Sol Casa C → Club BOARDED',
    ]);
    const school = world.trip().stops.find((one) => one.name === 'Escuela')!;
    expect([school.arrivedAt, school.departedAt]).toEqual([at(9), null]);
    // Repetirlo no cambia nada.
    await world.action('arrive', 'Escuela', { capturedAt: at(15) });
    expect(world.trip().stops.find((one) => one.name === 'Escuela')!.arrivedAt).toBe(at(9));
    // Sin hora, vale la del servidor.
    await world.action('arrive', 'Club');
    expect(world.trip().stops.find((one) => one.name === 'Club')!.arrivedAt).toBe('2026-12-16T12:00:00.000Z');
    expect(world.states()[2]).toBe('Sol Casa C → Club DROPPED_OFF');
  });

  it('[V-08] [V-18] «Llegué a» is only for destinations on the way out, «Salí de» on the way back', async () => {
    const world = await liveTrip();
    const home = await world.action('arrive', 'Casa A');
    expect(home.status).toBe(409);
    expect(home.body.error).toEqual({ code: 'NOT_A_DESTINATION', message: markMessages.notDestination });
    const depart = await world.action('depart', 'Escuela');
    expect(depart.body.error).toEqual({ code: 'WRONG_DIRECTION', message: markMessages.departOnOutbound });
    const back = await liveTrip('RETURN');
    const arrive = await back.action('arrive', 'Escuela');
    expect(arrive.body.error).toEqual({ code: 'WRONG_DIRECTION', message: markMessages.arriveOnReturn });
    const missing = await world.driverClient.post(`/trips/${world.trip().id}/stops/999999/arrive`, {});
    expect(missing.status).toBe(404);
  });

  it('[V-18] [RN-47] «Salí de» only once everyone of that destination is marked', async () => {
    const world = await liveTrip('RETURN');
    await world.mark([['Ana', 'BOARDED', 1]]);
    const refused = await world.action('depart', 'Escuela');
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'PASSENGERS_UNMARKED', message: 'Antes de salir, marcá a Leo.' });
    await world.mark([['Leo', 'NO_SHOW', 2]]);
    // Sol va al club: no hace falta para salir de la escuela.
    const left = await world.action('depart', 'Escuela', { capturedAt: at(5) });
    expect(left.status).toBe(200);
    expect(world.trip().stops.find((one) => one.name === 'Escuela')!.departedAt).toBe(at(5));
    await world.action('depart', 'Escuela', { capturedAt: at(8) });
    expect(world.trip().stops.find((one) => one.name === 'Escuela')!.departedAt).toBe(at(5));
    expect(markMessages.unmarked(['Ana', 'Leo'])).toBe('Antes de salir, marcá a Ana, Leo.');
  });

  it('[V-10] a canceled trip takes no «Llegué a»', async () => {
    const world = await liveTrip();
    await world.driverClient.post(`/trips/${world.trip().id}/cancel`, {});
    const refused = await world.action('arrive', 'Escuela');
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('TRIP_CLOSED');
  });

  it('[V-08] the hour must be a date and time', async () => {
    const world = await liveTrip();
    const refused = await world.action('arrive', 'Escuela', { capturedAt: 'ayer' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toEqual({ capturedAt: 'La hora no es válida.' });
  });
});

describe('terminar, cancelar y lo que falta (V-09, V-10, RN-44)', () => {
  it('[V-09] [RN-44] on the way out, what is left: homes without a mark and destinations without «Llegué»', async () => {
    const world = await liveTrip();
    await world.mark([['Ana', 'BOARDED', 1]]);
    const pending = async () => (await world.driverClient.get(`/trips/${world.trip().id}/pending`)).body;
    expect(await pending()).toEqual({
      passengers: [
        {
          id: world.who('Leo'),
          passenger: expect.objectContaining({ firstName: 'Leo' }),
          stop: { id: world.stop('Casa B'), name: 'Casa B' },
          missing: 'BOARDING',
        },
        {
          id: world.who('Sol'),
          passenger: expect.objectContaining({ firstName: 'Sol' }),
          stop: { id: world.stop('Casa C'), name: 'Casa C' },
          missing: 'BOARDING',
        },
      ],
      destinations: [{ id: world.stop('Escuela'), name: 'Escuela' }],
    });
    await world.mark([
      ['Leo', 'NO_SHOW', 2],
      ['Sol', 'NO_SHOW', 3],
    ]);
    await world.action('arrive', 'Escuela');
    expect(await pending()).toEqual({ passengers: [], destinations: [] });
  });

  it('[V-09] [RN-44] on the way back: who has no mark at the destination, who did not get off, and «Salí de»', async () => {
    const world = await liveTrip('RETURN');
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 1],
    ]);
    const pending = async () => (await world.driverClient.get(`/trips/${world.trip().id}/pending`)).body;
    const view = async () =>
      (await pending()) as {
        passengers: { stop: { name: string }; missing: string; passenger: { firstName: string } }[];
        destinations: { name: string }[];
      };
    let left = await view();
    // En la vuelta el club va primero: Sol se marca ahí.
    expect(left.passengers.map((one) => `${one.passenger.firstName} ${one.stop.name} ${one.missing}`)).toEqual([
      'Sol Club BOARDING',
      'Ana Casa A DROP_OFF',
    ]);
    expect(left.destinations.map((one) => one.name)).toEqual(['Club', 'Escuela']);
    await world.action('depart', 'Escuela');
    await world.mark([['Sol', 'NO_SHOW', 2]]);
    left = await view();
    expect(left.passengers.map((one) => `${one.passenger.firstName} ${one.stop.name} ${one.missing}`)).toEqual([
      'Ana Casa A DROP_OFF',
    ]);
    expect(left.destinations).toEqual([]);
  });

  it('[V-09] finishing closes the trip and frees the route; repeating it changes nothing', async () => {
    const world = await liveTrip();
    world.clock.advance(10 * 60 * 1000);
    const url = `/trips/${world.trip().id}/finish`;
    const finished = await world.driverClient.post(url);
    expect(finished.status).toBe(200);
    expect(finished.body).toMatchObject({
      status: 'FINISHED',
      finishedAt: '2026-12-16T12:10:00.000Z',
      cancellationReason: null,
    });
    world.clock.advance(60 * 1000);
    expect((await world.driverClient.post(url)).body).toEqual(finished.body);
    const cancel = await world.driverClient.post(`/trips/${world.trip().id}/cancel`, {});
    expect(cancel.status).toBe(409);
    expect(cancel.body.error).toEqual({ code: 'TRIP_CLOSED', message: tripAccessMessages.finished });
    expect((await world.today()).data[0].tripId).toBeNull();
  });

  it('[V-10] the company cancels from the web, with an optional reason', async () => {
    const world = await liveTrip();
    const url = `/trips/${world.trip().id}/cancel`;
    const canceled = await world.client.post(url, { reason: '  Se rompió el micro  ' });
    expect(canceled.status).toBe(200);
    expect(canceled.body).toMatchObject({
      status: 'CANCELED',
      finishedAt: '2026-12-16T12:00:00.000Z',
      cancellationReason: 'Se rompió el micro',
    });
    expect((await world.client.post(url, { reason: 'Otro' })).body.cancellationReason).toBe('Se rompió el micro');
    const finish = await world.driverClient.post(`/trips/${world.trip().id}/finish`);
    expect(finish.body.error).toEqual({ code: 'TRIP_CLOSED', message: tripAccessMessages.canceled });

    const other = await liveTrip();
    const blank = await other.driverClient.post(`/trips/${other.trip().id}/cancel`, { reason: '   ' });
    expect(blank.body.cancellationReason).toBeNull();
    const long = await other.driverClient.post(`/trips/${other.trip().id}/cancel`, { reason: 'x'.repeat(256) });
    expect(long.status).toBe(400);
    expect(long.body.error.fields).toEqual({ reason: 'El motivo puede tener hasta 255 letras.' });
  });

  it('[V-09] [V-10] [RN-08] another driver or company cannot finish, cancel or see what is left', async () => {
    const world = await liveTrip();
    const id = world.trip().id;
    const other = world.as(await world.userWith(['DRIVER']));
    const foreign = world.as(await world.userWith(['ADMIN'], world.other.id));
    for (const [as, path] of [
      [other, 'finish'],
      [other, 'cancel'],
      [foreign, 'finish'],
      [foreign, 'cancel'],
    ] as const) {
      expect((await as.post(`/trips/${id}/${path}`, {})).status).toBe(404);
    }
    expect((await other.get(`/trips/${id}/pending`)).status).toBe(404);
    expect((await world.driverClient.get(`/trips/${id}`)).body.status).toBe('IN_PROGRESS');
  });
});
