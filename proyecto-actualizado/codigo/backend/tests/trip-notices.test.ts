import { describe, expect, it } from 'vitest';
import { liveTrip } from './helpers/live-trip';
import type { tripWorld } from './helpers/trips';

type World = Awaited<ReturnType<typeof tripWorld>>;

/**
 * El viaje de liveTrip con familias: la mamá de Ana (responsable), su abuela (autorizada) y el papá de
 * Leo. Sol no tiene a nadie. Leo puede faltar ese día.
 */
async function noticeWorld(
  direction: 'OUTBOUND' | 'RETURN' = 'OUTBOUND',
  options: { leoAbsent?: boolean; solFamily?: boolean } = {},
) {
  const people: Record<string, bigint> = {};
  const prepare = async (world: World) => {
    const kid = (name: string) => world.memory.passengers.find((one) => one.firstName === name)!.id;
    const family = async (key: string, name: string, role: 'GUARDIAN' | 'AUTHORIZED') => {
      const user = await world.userWith([role]);
      for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
      world.memory.addFamily(user.userId, kid(name), role);
      people[key] = user.userId;
    };
    await family('mother', 'Ana', 'GUARDIAN');
    await family('grandmother', 'Ana', 'AUTHORIZED');
    await family('father', 'Leo', 'GUARDIAN');
    if (options.solFamily) await family('aunt', 'Sol', 'GUARDIAN');
    if (options.leoAbsent) world.absent(kid('Leo'));
  };
  const world = await liveTrip(direction, prepare);
  const kid = (name: string) => world.memory.passengers.find((one) => one.firstName === name)!.id;
  /** Los avisos que quedaron, como [persona, tipo, título]; solo los no retirados, salvo que se pida. */
  const notices = (withdrawn = false) =>
    world.memory.notifications
      .filter((one) => withdrawn || !one.withdrawnAt)
      .map((one) => [Object.keys(people).find((key) => people[key] === one.userId), one.type, one.title]);
  return { ...world, people, kid, notices };
}

describe('avisos del viaje a las familias (N-01, N-03 a N-06, N-15, N-16)', () => {
  it('[N-01] starting the way out tells the families of each one who rides that day', async () => {
    const world = await noticeWorld('OUTBOUND', { leoAbsent: true });
    expect(world.notices()).toEqual([
      ['mother', 'DEPARTED', 'Salió el micro'],
      ['grandmother', 'DEPARTED', 'Salió el micro'],
    ]);
    const tripId = BigInt(world.trip().id);
    expect(world.memory.notifications[0]).toEqual({
      id: expect.any(BigInt),
      userId: world.people.mother,
      companyId: world.company.id,
      type: 'DEPARTED',
      title: 'Salió el micro',
      body: 'Escuela (ida)',
      passengerId: world.kid('Ana'),
      tripId,
      messageId: null,
      data: { tripId: tripId.toString(), passengerId: world.kid('Ana').toString() },
      readAt: null,
      withdrawnAt: null,
      createdAt: new Date('2026-12-16T12:00:00Z'),
    });
  });

  it('[N-01] [N-15] on the way back, starting says nothing: it is told per destination', async () => {
    const world = await noticeWorld('RETURN');
    expect(world.notices()).toEqual([]);
  });

  it('[N-03] [N-04] [V-07] Subió and No está, once per passenger and trip', async () => {
    const world = await noticeWorld();
    world.memory.notifications.length = 0;
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 2],
      ['Sol', 'BOARDED', 3],
    ]);
    expect(world.notices()).toEqual([
      ['mother', 'BOARDED', 'Ana subió'],
      ['grandmother', 'BOARDED', 'Ana subió'],
      ['father', 'NO_SHOW', 'Leo no estaba en la parada'],
    ]);
    // La misma marca otra vez, o una más vieja que llega tarde de la cola, no vuelve a avisar.
    await world.mark([['Ana', 'BOARDED', 4]]);
    await world.mark([['Leo', 'BOARDED', 1]]);
    expect(world.notices()).toHaveLength(3);
  });

  it('[N-16] a correction withdraws the wrong notice and says what really happened', async () => {
    const world = await noticeWorld();
    world.memory.notifications.length = 0;
    world.realtime.sent.length = 0;
    await world.mark([['Ana', 'BOARDED', 1]]);
    const markOf = () => world.memory.marks.at(-1)!.id.toString();
    world.clock.advance(60_000);
    await world.mark([['Ana', 'NO_SHOW', 2, markOf()]]);
    expect(world.notices()).toEqual([
      ['mother', 'CORRECTION', 'Corrección: Ana no estaba en la parada'],
      ['grandmother', 'CORRECTION', 'Corrección: Ana no estaba en la parada'],
    ]);
    expect(world.memory.notifications.slice(0, 2).map((one) => one.withdrawnAt)).toEqual([
      new Date('2026-12-16T12:01:00Z'),
      new Date('2026-12-16T12:01:00Z'),
    ]);
    // A cada una le llega en vivo cuál salió de su bandeja y el aviso nuevo (F-12).
    const [first, second] = world.memory.notifications;
    const live = world.realtime.sent.filter((one) => one.event.startsWith('notification:'));
    expect(live.filter((one) => one.event === 'notification:withdrawn')).toEqual([
      {
        rooms: [`user:${world.people.mother}`],
        event: 'notification:withdrawn',
        payload: { ids: [first!.id.toString()] },
      },
      {
        rooms: [`user:${world.people.grandmother}`],
        event: 'notification:withdrawn',
        payload: { ids: [second!.id.toString()] },
      },
    ]);
    expect(live.filter((one) => one.event === 'notification:new').map((one) => one.rooms)).toEqual([
      [`user:${world.people.mother}`],
      [`user:${world.people.grandmother}`],
      [`user:${world.people.mother}`],
      [`user:${world.people.grandmother}`],
    ]);
    await world.mark([['Ana', 'BOARDED', 3, markOf()]]);
    expect(world.notices()).toEqual([
      ['mother', 'CORRECTION', 'Corrección: Ana sí subió'],
      ['grandmother', 'CORRECTION', 'Corrección: Ana sí subió'],
    ]);
    expect(world.notices(true)).toHaveLength(6);
    // Una marca nueva que no corrige deja la corrección donde está.
    await world.mark([['Ana', 'NO_SHOW', 4]]);
    expect(world.notices()).toEqual([
      ['mother', 'CORRECTION', 'Corrección: Ana sí subió'],
      ['grandmother', 'CORRECTION', 'Corrección: Ana sí subió'],
      ['mother', 'NO_SHOW', 'Ana no estaba en la parada'],
      ['grandmother', 'NO_SHOW', 'Ana no estaba en la parada'],
    ]);
  });

  it('[N-16] a correction of a mark the family never heard of is a plain notice', async () => {
    const world = await noticeWorld();
    world.memory.notifications.length = 0;
    await world.mark([['Leo', 'BOARDED', 1]]);
    // Primero corrige y la familia nunca supo de la marca anterior: solo el aviso nuevo.
    world.memory.notifications.length = 0;
    const first = world.memory.marks.at(-1)!.id.toString();
    await world.mark([
      ['Ana', 'BOARDED', 2],
      ['Leo', 'NO_SHOW', 3, first],
    ]);
    expect(world.notices()).toEqual([
      ['mother', 'BOARDED', 'Ana subió'],
      ['grandmother', 'BOARDED', 'Ana subió'],
      ['father', 'CORRECTION', 'Corrección: Leo no estaba en la parada'],
    ]);
  });

  it('[N-16] correcting someone who was set back to «No viaja» meanwhile is a plain notice', async () => {
    const world = await noticeWorld();
    await world.mark([['Leo', 'BOARDED', 1]]);
    const leo = world.memory.fullTrips[0]!.passengers.find((one) => one.passenger.firstName === 'Leo')!;
    leo.status = 'NOT_RIDING';
    world.memory.notifications.length = 0;
    await world.mark([['Leo', 'NO_SHOW', 2, world.memory.marks.at(-1)!.id.toString()]]);
    expect(world.notices()).toEqual([['father', 'NO_SHOW', 'Leo no estaba en la parada']]);
  });

  it('[N-06] [RN-43] «Llegué a» tells only the families of the ones going to that destination, once', async () => {
    const world = await noticeWorld();
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 2],
      ['Sol', 'BOARDED', 3],
    ]);
    world.memory.notifications.length = 0;
    await world.action('arrive', 'Escuela');
    expect(world.notices()).toEqual([
      ['mother', 'ARRIVED_AT_DESTINATION', 'Ana llegó a Escuela'],
      ['grandmother', 'ARRIVED_AT_DESTINATION', 'Ana llegó a Escuela'],
    ]);
    expect((await world.action('arrive', 'Escuela')).status).toBe(200);
    expect(world.notices()).toHaveLength(2);
  });

  it('[N-15] [N-05] on the way back: «Salí de» with the ones who got on there, and Bajó at home', async () => {
    const world = await noticeWorld('RETURN', { solFamily: true });
    await world.mark([
      ['Ana', 'BOARDED', 1],
      ['Leo', 'NO_SHOW', 2],
      ['Sol', 'BOARDED', 3],
    ]);
    world.memory.notifications.length = 0;
    expect((await world.action('depart', 'Escuela')).status).toBe(200);
    expect(world.notices()).toEqual([
      ['mother', 'LEFT_DESTINATION', 'Salió de Escuela con Ana'],
      ['grandmother', 'LEFT_DESTINATION', 'Salió de Escuela con Ana'],
    ]);
    // Sol subió en el club: no sale con el micro de la escuela.
    expect((await world.action('depart', 'Escuela')).status).toBe(200);
    expect(world.notices()).toHaveLength(2);

    world.memory.notifications.length = 0;
    await world.mark([['Ana', 'DROPPED_OFF', 10]]);
    const home = world.trip().stops.find((one) => one.name === 'Casa A')!.addressLine;
    expect(world.notices()).toEqual([
      ['mother', 'DROPPED_OFF', `Ana bajó en ${home}`],
      ['grandmother', 'DROPPED_OFF', `Ana bajó en ${home}`],
    ]);
  });

  it('[RN-53] whoever turned a type off does not get it; a failing notice never stops the mark', async () => {
    const world = await noticeWorld();
    await world.services.notificationPreferences.update(world.people.mother!, { types: { BOARDED: false } });
    world.memory.notifications.length = 0;
    await world.mark([['Ana', 'BOARDED', 1]]);
    expect(world.notices()).toEqual([['grandmother', 'BOARDED', 'Ana subió']]);

    world.memory.repositories.notifications.create = async () => {
      throw new Error('database down');
    };
    const response = await world.mark([['Leo', 'BOARDED', 2]]);
    expect(response.status).toBe(200);
    expect(world.states()[1]).toBe('Leo Casa B → Escuela BOARDED');
  });
});
