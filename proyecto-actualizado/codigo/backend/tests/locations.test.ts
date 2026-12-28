import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { tripAccessMessages } from '../src/services/trip-access';
import { tripWorld } from './helpers/trips';

// El reloj de los tests arranca a las 12:00 UTC del 16/12: el viaje empieza ahí. El token dura
// 15 minutos, así que el reloj avanza menos que eso.
const at = (minute: number, second = 0) =>
  `2026-12-16T12:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}.000Z`;
/** Puntos sobre la misma calle, de a 0,01° de latitud (unos 1112 m). */
const point = (step: number, minute: number, extra: object = {}) => ({
  lat: -34.9 - step / 100,
  lng: -56.16,
  capturedAt: at(minute),
  ...extra,
});

async function liveTrip() {
  const world = await tripWorld();
  const route = await world.activeRoute([['Ana', 'A']]);
  const started = await world.start(route.id);
  if (started.status !== 201) throw new Error(JSON.stringify(started.body));
  const id: string = started.body.id;
  const send = (points: unknown[], as = world.driverClient) => as.post(`/trips/${id}/locations`, { points });
  const path = (as = world.client) => as.get(`/trips/${id}/locations`);
  return { ...world, id, send, path };
}

describe('GPS del viaje (V-12, V-13, H-01)', () => {
  it('[V-12] [H-01] the driver sends points and the company sees the path in order, with kilometers and duration', async () => {
    const world = await liveTrip();
    const saved = await world.send([point(2, 4), point(0, 0), point(1, 2)]);
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ saved: 3 });

    world.clock.advance(12 * 60_000);
    expect((await world.driverClient.post(`/trips/${world.id}/finish`, {})).status).toBe(200);
    world.clock.advance(2 * 60_000);
    const path = await world.path();
    expect(path.status).toBe(200);
    expect(path.body).toEqual({
      points: [
        { lat: -34.9, lng: -56.16, capturedAt: at(0) },
        { lat: -34.91, lng: -56.16, capturedAt: at(2) },
        { lat: -34.92, lng: -56.16, capturedAt: at(4) },
      ],
      // 2 × 1112 m.
      distanceKm: 2.2,
      // Del inicio a cuando terminó, no hasta ahora.
      durationMinutes: 12,
    });
  });

  it('[V-12] keeps accuracy, speed and heading as the columns take them', async () => {
    const world = await liveTrip();
    await world.send([
      { lat: -34.12345678, lng: -56.98765432, accuracyM: 12.6, speed: 41.237, heading: 359.6, capturedAt: at(1) },
      { lat: -34.1, lng: -56.9, accuracyM: 99_999, speed: 0, heading: 90, capturedAt: at(2) },
      { lat: -34.2, lng: -56.8, capturedAt: at(3) },
    ]);
    expect(world.memory.locations.map(({ tripId: _trip, ...rest }) => rest)).toEqual([
      {
        lat: -34.123457,
        lng: -56.987654,
        accuracyM: 13,
        speed: 41.24,
        heading: 0,
        capturedAt: new Date(at(1)),
        receivedAt: new Date(at(0)),
      },
      {
        lat: -34.1,
        lng: -56.9,
        accuracyM: 32_767,
        speed: 0,
        heading: 90,
        capturedAt: new Date(at(2)),
        receivedAt: new Date(at(0)),
      },
      {
        lat: -34.2,
        lng: -56.8,
        accuracyM: null,
        speed: null,
        heading: null,
        capturedAt: new Date(at(3)),
        receivedAt: new Date(at(0)),
      },
    ]);
  });

  it('[V-13] a point sent again from the queue is saved once', async () => {
    const world = await liveTrip();
    expect((await world.send([point(0, 0), point(1, 1), point(1, 1)])).body).toEqual({ saved: 2 });
    expect((await world.send([point(1, 1), point(2, 2)])).body).toEqual({ saved: 1 });
    expect((await world.path()).body.points).toHaveLength(3);
  });

  it('[RN-44] a finished trip takes the late points of the queue, but not the ones after it finished', async () => {
    const world = await liveTrip();
    world.clock.advance(10 * 60_000);
    await world.driverClient.post(`/trips/${world.id}/finish`, {});
    world.clock.advance(3 * 60_000);
    // Terminó a las 12:10: el de las 12:10 todavía vale; el de las 12:10:01, no.
    const late = await world.send([point(0, 5), { ...point(1, 10) }, { ...point(2, 10), capturedAt: at(10, 1) }]);
    expect(late.body).toEqual({ saved: 2 });
    expect((await world.path()).body.points.map((one: { capturedAt: string }) => one.capturedAt)).toEqual([
      at(5),
      at(10),
    ]);
  });

  it('[RN-44] [V-10] a canceled trip takes no more points', async () => {
    const world = await liveTrip();
    await world.send([point(0, 0)]);
    await world.driverClient.post(`/trips/${world.id}/cancel`, {});
    const refused = await world.send([point(1, 0, { capturedAt: at(0, 1) })]);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'TRIP_CLOSED', message: tripAccessMessages.canceled });
    expect(world.memory.locations).toHaveLength(1);
  });

  it('[H-01] while the trip goes on, the duration runs until now; with no points, the path is empty', async () => {
    const world = await liveTrip();
    world.clock.advance(7 * 60_000 + 29_000);
    expect((await world.path()).body).toEqual({ points: [], distanceKm: 0, durationMinutes: 7 });
    world.clock.advance(2_000);
    expect((await world.path()).body.durationMinutes).toBe(8);
  });

  it('[V-12] [RN-08] only the trip’s driver sends points; another company never sees the path', async () => {
    const world = await liveTrip();
    for (const user of [await world.userWith(['DRIVER']), await world.userWith(['ADMIN', 'DRIVER'])]) {
      const refused = await world.send([point(0, 0)], world.as(user));
      expect(refused.status).toBe(404);
      expect(refused.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    // El administrador no manda GPS, y el conductor no ve el camino (doc 8: solo la empresa).
    expect((await world.send([point(0, 0)], world.client)).status).toBe(403);
    expect((await world.path(world.driverClient)).status).toBe(403);
    const foreign = world.as(await world.userWith(['ADMIN'], world.other.id));
    expect((await world.path(foreign)).status).toBe(404);
    expect((await world.send([point(0, 0)], foreign)).status).toBe(403);
    expect(world.memory.locations).toHaveLength(0);
  });

  it('[V-12] a batch has from 1 to 500 points, each in range and with its time', async () => {
    const world = await liveTrip();
    const fields = async (points: unknown[]) => (await world.send(points)).body.error.fields;
    expect(await fields([])).toEqual({ points: 'Mandá al menos un punto.' });
    expect(await fields(Array.from({ length: 501 }, (_, i) => point(0, 0, { capturedAt: at(0, i % 60) })))).toEqual({
      points: 'Mandá hasta 500 puntos por vez.',
    });
    expect(await fields([{ lat: -34.9, lng: -56.1 }])).toEqual({
      'points.0.capturedAt': 'Falta cuándo se tomó el punto.',
    });
    expect(Object.keys(await fields([point(0, 0, { lat: 90.1 }), point(0, 0, { lng: -180.1 })]))).toEqual([
      'points.0.lat',
      'points.1.lng',
    ]);
    expect(Object.keys(await fields([point(0, 0, { accuracyM: -1, speed: 1000, heading: 360.5 })]))).toEqual([
      'points.0.accuracyM',
      'points.0.speed',
      'points.0.heading',
    ]);
    expect(await fields(['x'])).toEqual({ 'points.0': expect.any(String) });
    expect(
      (
        await world.send(
          Array.from({ length: 500 }, (_, i) => point(0, 0, { capturedAt: at(i % 60, Math.floor(i / 60)) })),
        )
      ).body,
    ).toEqual({ saved: 500 });
    expect(world.memory.locations).toHaveLength(500);
  });
});
