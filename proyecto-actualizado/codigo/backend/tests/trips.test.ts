import type { Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { tripMessages } from '../src/services/trip.service';
import { routeWorld, type Home } from './helpers/routes';

const CLIENT = 'b3c1f0aa-0d4e-4a8e-9f00-000000000001';
const OTHER_CLIENT = 'b3c1f0aa-0d4e-4a8e-9f00-000000000002';
// El reloj de los tests: miércoles 16/12/2026, 9:00 en Montevideo.
const TODAY = '2026-12-16';

async function tripWorld() {
  const world = await routeWorld();
  const { client, vehicle, driver } = world;
  const driverClient = world.as(driver);

  /** Un recorrido de ida confirmado, del conductor, con esos chicos. */
  async function activeRoute(kids: [string, Home][], data: object = {}, driverId = driver.userId) {
    const route = await world.draft({ roundTrip: false, name: 'Ida escuela' });
    await client.patch(`/routes/${route.id}`, {
      vehicleId: vehicle.id.toString(),
      driverId: driverId.toString(),
      ...data,
    });
    const children = kids.map(([name, home]) => world.child(name, home));
    await world.assign(
      route.id,
      children.map((one) => one.id),
    );
    const confirmed = await client.post(`/routes/${route.id}/confirm`);
    if (confirmed.status !== 200) throw new Error(JSON.stringify(confirmed.body));
    return { id: route.id, children };
  }
  const start = (routeId: string, clientId = CLIENT, as = driverClient) => as.post('/trips', { routeId, clientId });
  const absent = (passengerId: bigint) =>
    world.memory.absences.push({ passengerId, direction: 'BOTH', from: TODAY, to: TODAY });
  const today = async () => (await driverClient.get('/trips/today')).body;

  return { ...world, driverClient, activeRoute, start, absent, today };
}

/** El viaje en pocas palabras: cada parada con su hora, y cada pasajero con dónde sube, dónde baja y su estado. */
const summary = (trip: Trip) => {
  const stop = (id: string) => trip.stops.find((one) => one.id === id)!.name;
  return {
    stops: trip.stops.map((one) => `${one.type} ${one.name} ${one.estimatedTime}`),
    passengers: trip.passengers.map(
      (one) => `${one.passenger.firstName} ${stop(one.homeStopId)} → ${stop(one.destinationStopId)} ${one.status}`,
    ),
  };
};

describe('viajes de hoy (V-01, V-11)', () => {
  it('[V-01] [V-11] lists only the driver’s active routes that run today, by departure, with who rides and who does not', async () => {
    const world = await tripWorld();
    const late = await world.activeRoute(
      [
        ['Ana', 'A'],
        ['Leo', 'B'],
        ['Sol', 'C'],
      ],
      { departureTime: '07:30' },
    );
    const early = await world.activeRoute([['Bruno', 'C']], { departureTime: '06:45' });
    // No salen hoy, no están activos o son de otro conductor: no aparecen.
    await world.activeRoute([['Juan', 'A']], { weekdays: [1, 2, 4, 5] });
    const inactive = await world.activeRoute([['Paz', 'A']]);
    await world.client.post(`/routes/${inactive.id}/deactivate`);
    await world.draft({ roundTrip: false });
    const otherDriver = await world.userWith(['DRIVER']);
    await world.activeRoute([['Tomás', 'B']], {}, otherDriver.userId);
    world.absent(late.children[1]!.id);

    expect(await world.today()).toEqual({
      date: TODAY,
      data: [
        {
          route: { id: early.id, name: 'Ida escuela', direction: 'OUTBOUND', departureTime: '06:45' },
          passengers: 1,
          notRiding: 0,
          tripId: null,
        },
        {
          route: { id: late.id, name: 'Ida escuela', direction: 'OUTBOUND', departureTime: '07:30' },
          passengers: 2,
          notRiding: 1,
          tripId: null,
        },
      ],
    });
  });

  it('[V-01] a route with a trip in progress says which one, to continue it', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    const { body: trip } = await world.start(route.id);
    expect((await world.today()).data.map((one: { tripId: string | null }) => one.tripId)).toEqual([trip.id]);
  });

  it('[V-01] [RN-40] today is the company’s day: late at night in Montevideo it is still Wednesday', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']], { weekdays: [3] });
    /** El conductor, con una sesión nueva (la anterior venció al adelantar el reloj). */
    const driverAt = async (hours: number) => {
      world.clock.advance(hours * 60 * 60 * 1000);
      const { tokens } = (await world.login(world.driver.email)).body;
      return world.as({ token: tokens.accessToken });
    };
    // Jueves 17 a la 01:30 UTC = miércoles 16 a las 22:30 en Montevideo.
    const late = await driverAt(13.5);
    expect((await late.get('/trips/today')).body.date).toBe(TODAY);
    const started = await world.start(route.id, CLIENT, late);
    expect(started.status).toBe(201);
    expect(started.body.date).toBe(TODAY);
    // A la 01:00 del jueves en Montevideo, el recorrido (solo de miércoles) ya no sale.
    const thursday = await driverAt(2.5);
    expect((await thursday.get('/trips/today')).body).toEqual({ date: '2026-12-17', data: [] });
    expect((await world.start(route.id, OTHER_CLIENT, thursday)).body.error.code).toBe('NOT_TODAY');
  });
});

describe('iniciar un viaje (V-02, V-03, RN-40, RN-41)', () => {
  it('[V-02] [RN-41] copies the stops and passengers of the day; whoever is absent is «No viaja»', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([
      ['Ana', 'A'],
      ['Leo', 'B'],
    ]);
    world.absent(route.children[1]!.id);
    const started = await world.start(route.id);
    expect(started.status).toBe(201);
    const trip: Trip = started.body;
    expect(trip).toMatchObject({
      route: { id: route.id, name: 'Ida escuela' },
      direction: 'OUTBOUND',
      date: TODAY,
      status: 'IN_PROGRESS',
      startedAt: '2026-12-16T12:00:00.000Z',
      finishedAt: null,
      vehicle: { id: world.vehicle.id.toString(), licensePlate: world.vehicle.licensePlate, seats: 2 },
      driver: { id: world.driver.userId.toString(), firstName: 'Ana', lastName: 'Pérez' },
    });
    expect(trip.stops.map(({ id: _id, ...stop }) => stop)).toEqual([
      {
        type: 'ADDRESS',
        name: 'Casa A',
        addressLine: 'Calle A',
        lat: -34.9,
        lng: -56.2,
        estimatedTime: '07:00',
        arrivedAt: null,
        departedAt: null,
      },
      {
        type: 'ADDRESS',
        name: 'Casa B',
        addressLine: 'Calle B',
        lat: -34.9,
        lng: -56.17,
        estimatedTime: '07:05',
        arrivedAt: null,
        departedAt: null,
      },
      {
        type: 'DESTINATION',
        name: 'Escuela',
        addressLine: 'Calle 1',
        lat: -34.9,
        lng: -56.1,
        estimatedTime: '07:10',
        arrivedAt: null,
        departedAt: null,
      },
    ]);
    expect(summary(trip).passengers).toEqual(['Ana Casa A → Escuela PENDING', 'Leo Casa B → Escuela NOT_RIDING']);
    expect(trip.passengers.map((one) => one.passenger.id)).toEqual(route.children.map((one) => one.id.toString()));
    expect(await world.driverClient.get(`/trips/${trip.id}`).then((r) => r.body)).toEqual(trip);
  });

  it('[V-02] [R-08] leaves out whoever is outside their dates on the route', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    await world.assign(route.id, [world.child('Leo', 'B').id], { startDate: '2026-12-17' });
    const trip: Trip = (await world.start(route.id)).body;
    expect(summary(trip)).toEqual({
      stops: ['ADDRESS Casa A 07:00', 'DESTINATION Escuela 07:05'],
      passengers: ['Ana Casa A → Escuela PENDING'],
    });
  });

  it('[V-02] [RN-41] a later change of the route does not touch the trip in progress', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([
      ['Ana', 'A'],
      ['Leo', 'B'],
    ]);
    const trip: Trip = (await world.start(route.id)).body;
    await world.client.delete(`/routes/${route.id}/passengers/${route.children[1]!.id}`);
    await world.assign(route.id, [world.child('Sol', 'C').id]);
    expect((await world.driverClient.get(`/trips/${trip.id}`)).body).toEqual(trip);
  });

  it('[V-03] [RN-40] only one trip in progress per route', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    expect((await world.start(route.id)).status).toBe(201);
    const second = await world.start(route.id, OTHER_CLIENT);
    expect(second.status).toBe(409);
    expect(second.body.error).toEqual({ code: 'TRIP_IN_PROGRESS', message: tripMessages.inProgress });
  });

  it('[V-03] [V-13] the same request twice (no signal, the phone repeats it) gives the same trip', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    const first = await world.start(route.id);
    const again = await world.start(route.id);
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body).toEqual(first.body);
  });

  it('[V-03] two taps at the same time never create two trips', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    const same = await Promise.all([world.start(route.id), world.start(route.id)]);
    expect(same.map((one) => one.status).sort()).toEqual([200, 201]);
    expect(same[0]!.body).toEqual(same[1]!.body);

    const other = await world.activeRoute([['Leo', 'B']]);
    const two = await Promise.all([
      world.start(other.id, 'b3c1f0aa-0d4e-4a8e-9f00-00000000000a'),
      world.start(other.id, 'b3c1f0aa-0d4e-4a8e-9f00-00000000000b'),
    ]);
    expect(two.map((one) => one.status).sort()).toEqual([201, 409]);
  });

  it('[V-03] a phone id already used for another trip is refused', async () => {
    const world = await tripWorld();
    const first = await world.activeRoute([['Ana', 'A']]);
    const second = await world.activeRoute([['Leo', 'B']]);
    await world.start(first.id);
    const refused = await world.start(second.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'CLIENT_ID_TAKEN', message: tripMessages.clientIdTaken });
    // Ni otro conductor que repite el pedido recibe el viaje.
    const other = await world.userWith(['DRIVER']);
    const stolen = await world.start(first.id, CLIENT, world.as(other));
    expect(stolen.status).toBe(409);
    expect(stolen.body.error.code).toBe('CLIENT_ID_TAKEN');
  });

  it('[V-03] at the same time, a phone id used for another route is refused too', async () => {
    const world = await tripWorld();
    const first = await world.activeRoute([['Ana', 'A']]);
    const second = await world.activeRoute([['Leo', 'B']]);
    const both = await Promise.all([world.start(first.id), world.start(second.id)]);
    expect(both.map((one) => one.status)).toEqual([201, 409]);
    expect(both[1]!.body.error.code).toBe('CLIENT_ID_TAKEN');
  });

  it('[RN-40] a route that does not run today cannot start', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']], { weekdays: [1, 2, 4, 5, 6, 7] });
    const refused = await world.start(route.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'NOT_TODAY', message: tripMessages.notToday });
  });

  it('[V-01] [RN-40] an inactive route cannot start', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    await world.client.post(`/routes/${route.id}/deactivate`);
    const refused = await world.start(route.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'ROUTE_NOT_ACTIVE', message: tripMessages.notActive });
  });

  it('[V-02] a route left without a vehicle cannot start', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    world.memory.routes.find((one) => one.id.toString() === route.id)!.vehicleId = null;
    const refused = await world.start(route.id);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'ROUTE_INCOMPLETE', message: tripMessages.noVehicle });
  });

  it('[V-01] [RN-08] only the route’s own driver starts it; another driver or an administrator gets 404', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    const other = await world.userWith(['DRIVER']);
    const both = await world.userWith(['ADMIN', 'DRIVER']);
    for (const user of [other, both]) {
      const refused = await world.start(route.id, CLIENT, world.as(user));
      expect(refused.status).toBe(404);
      expect(refused.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    const foreign = await world.userWith(['DRIVER'], world.other.id);
    expect((await world.start(route.id, CLIENT, world.as(foreign))).status).toBe(404);
  });

  it('[V-02] the route and the phone id are required', async () => {
    const world = await tripWorld();
    const refused = await world.driverClient.post('/trips', { routeId: 'x' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toEqual({
      routeId: 'El id no es válido.',
      clientId: 'Falta el identificador del viaje en el celular.',
    });
  });
});

describe('ver un viaje (V-04)', () => {
  it('[V-04] the driver sees their trip and the company sees all; another driver or company gets 404', async () => {
    const world = await tripWorld();
    const route = await world.activeRoute([['Ana', 'A']]);
    const trip: Trip = (await world.start(route.id)).body;
    expect((await world.client.get(`/trips/${trip.id}`)).body).toEqual(trip);
    const other = await world.userWith(['DRIVER']);
    const foreign = await world.userWith(['ADMIN'], world.other.id);
    for (const user of [other, foreign]) {
      const refused = await world.as(user).get(`/trips/${trip.id}`);
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('NOT_FOUND');
    }
    expect((await world.client.get('/trips/999999')).status).toBe(404);
  });
});
