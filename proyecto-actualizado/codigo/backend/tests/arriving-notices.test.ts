import { describe, expect, it } from 'vitest';
import { arrivingTexts, minutesAway } from '../src/services/arriving-notices';
import { at, liveTrip } from './helpers/live-trip';
import type { tripWorld } from './helpers/trips';

type World = Awaited<ReturnType<typeof tripWorld>>;
const METERS_PER_DEGREE = (6_371_000 * Math.PI) / 180;

/** El viaje de liveTrip con la mamá de Ana (5 minutos, por defecto) y su abuela (eligió 10). */
async function arrivingWorld(direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND') {
  const people: Record<string, bigint> = {};
  const prepare = async (world: World) => {
    const ana = world.memory.passengers.find((one) => one.firstName === 'Ana')!.id;
    for (const [key, role] of [
      ['mother', 'GUARDIAN'],
      ['grandmother', 'AUTHORIZED'],
    ] as const) {
      const user = await world.userWith([role]);
      for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
      world.memory.addFamily(user.userId, ana, role);
      people[key] = user.userId;
    }
    await world.services.notificationPreferences.update(people.grandmother!, { arrivingNoticeMinutes: 10 });
  };
  const world = await liveTrip(direction, prepare);
  const home = world.trip().stops.find((one) => one.name === 'Casa A')!;
  let minute = 10;
  /** El micro a esa distancia al norte de la casa de Ana, a esa velocidad (km/h). */
  const busAt = (meters: number, speed: number | null = 30, capturedAt = at(minute++)) =>
    world.driverClient.post(`/trips/${world.trip().id}/locations`, {
      points: [
        { lat: home.lat + meters / METERS_PER_DEGREE, lng: home.lng, ...(speed !== null && { speed }), capturedAt },
      ],
    });
  const arriving = () =>
    world.memory.notifications
      .filter((one) => one.type === 'ARRIVING')
      .map((one) => [Object.keys(people).find((key) => people[key] === one.userId), one.title]);
  return { ...world, people, home, busAt, arriving };
}

describe('«Está llegando» (N-02, RN-51)', () => {
  it('[N-02] [RN-51] reaches each person at the minutes they chose, once, even if the estimate goes up and down', async () => {
    const world = await arrivingWorld();
    // A 30 km/h son 500 m por minuto.
    expect((await world.busAt(5300)).status).toBe(200);
    expect(world.arriving()).toEqual([]);
    expect(world.memory.arrivingNotified.size).toBe(0);
    await world.busAt(5000);
    expect(world.arriving()).toEqual([['grandmother', 'Está llegando, en unos 10 minutos']]);
    const sent = world.memory.notifications.find((one) => one.type === 'ARRIVING')!;
    expect(sent).toMatchObject({
      body: 'Ana · Escuela (ida)',
      passengerId: world.memory.passengers.find((one) => one.firstName === 'Ana')!.id,
      tripId: BigInt(world.trip().id),
      data: {
        tripId: world.trip().id,
        passengerId: world.memory.passengers.find((one) => one.firstName === 'Ana')!.id.toString(),
      },
    });
    expect([...world.memory.arrivingNotified.keys()]).toEqual([BigInt(world.who('Ana'))]);
    const tripPassenger = BigInt(world.who('Ana'));
    expect(world.memory.arrivingNotified.get(tripPassenger)).toEqual(new Date('2026-12-16T12:00:00Z'));
    await world.busAt(2800);
    expect(world.arriving()).toHaveLength(1);
    await world.busAt(2500);
    expect(world.arriving()).toEqual([
      ['grandmother', 'Está llegando, en unos 10 minutos'],
      ['mother', 'Está llegando, en unos 5 minutos'],
    ]);
    world.clock.advance(60_000);
    await world.busAt(4000);
    await world.busAt(1000);
    expect(world.arriving()).toHaveLength(2);
    // El primero que salió queda marcado.
    expect(world.memory.arrivingNotified.get(tripPassenger)).toEqual(new Date('2026-12-16T12:00:00Z'));
  });

  it('[N-02] [RN-51] without an estimate (stopped or no speed), when the bus is within 200 m of the stop', async () => {
    const world = await arrivingWorld();
    await world.busAt(250, null);
    // Justo a 200 m todavía no: «a menos de».
    await world.busAt(200, null);
    expect(world.arriving()).toEqual([]);
    // Casi parado cuenta como sin estimación.
    await world.busAt(199, 4.9);
    expect(world.arriving()).toEqual([
      ['mother', 'Está llegando'],
      ['grandmother', 'Está llegando'],
    ]);
  });

  it('[N-02] the distance can be changed with the parameter', async () => {
    const world = await arrivingWorld();
    world.memory.parameters.set('arriving_fallback_meters', '500');
    await world.busAt(450, null);
    expect(world.arriving()).toHaveLength(2);
  });

  it('[N-02] says «en un minuto o menos» when it is that close', () => {
    expect(minutesAway(400, 30)).toBe(1);
    expect(minutesAway(1000, 30)).toBe(2);
    expect(minutesAway(1000, 5)).toBe(12);
    expect(minutesAway(1000, 4.99)).toBeNull();
    expect(minutesAway(1000, null)).toBeNull();
    expect([0, 1, 2].map(arrivingTexts.minutes)).toEqual([
      'Está llegando, en un minuto o menos',
      'Está llegando, en un minuto o menos',
      'Está llegando, en unos 2 minutos',
    ]);
  });

  it('[N-02] not after she got on, nor with old points from the queue, nor once the trip ended', async () => {
    const world = await arrivingWorld();
    await world.busAt(6000, 30, at(30));
    // Un punto viejo de la cola: el micro sigue donde dice el último.
    await world.busAt(100, 30, at(20));
    expect(world.arriving()).toEqual([]);
    await world.busAt(100, 30, at(31));
    expect(world.arriving().map(([, title]) => title)).toEqual([
      'Está llegando, en un minuto o menos',
      'Está llegando, en un minuto o menos',
    ]);

    const other = await arrivingWorld();
    await other.mark([['Ana', 'BOARDED', 1]]);
    await other.busAt(100);
    expect(other.arriving()).toEqual([]);
  });

  it('[N-02] on the way back, only once the bus left her destination with her on board', async () => {
    const world = await arrivingWorld('RETURN');
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 2],
    ]);
    await world.busAt(100);
    expect(world.arriving()).toEqual([]);
    await world.action('depart', 'Escuela');
    await world.busAt(100);
    expect(world.arriving()).toHaveLength(2);
  });

  it('[N-02] [RN-53] skips whoever turned it off; a failing check never stops the GPS', async () => {
    const world = await arrivingWorld();
    await world.services.notificationPreferences.update(world.people.mother!, { types: { ARRIVING: false } });
    await world.busAt(100);
    expect(world.arriving()).toEqual([['grandmother', 'Está llegando, en un minuto o menos']]);

    const broken = await arrivingWorld();
    broken.memory.repositories.notifications.sentTo = async () => {
      throw new Error('database down');
    };
    const response = await broken.busAt(100);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ saved: 1 });
    expect(broken.logLines.find((line) => line.msg === 'arriving check failed')).toMatchObject({
      level: 50,
      err: { message: 'database down' },
    });
  });
});
