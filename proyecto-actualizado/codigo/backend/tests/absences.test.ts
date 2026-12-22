import { absenceMessages } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { absenceServiceMessages } from '../src/services/absence.service';
import { TODAY, tripWorld } from './helpers/trips';

const TOMORROW = '2026-12-17';
const YESTERDAY = '2026-12-15';

/** Ana y Leo van en la ida del conductor; la mamá de Ana es su responsable y la abuela, autorizada. */
async function absenceWorld() {
  const world = await tripWorld();
  const route = await world.activeRoute([
    ['Ana', 'A'],
    ['Leo', 'B'],
  ]);
  const [ana, leo] = route.children as [(typeof route.children)[number], (typeof route.children)[number]];
  const family = async (role: 'GUARDIAN' | 'AUTHORIZED', passengerId = ana.id) => {
    const user = await world.userWith([role]);
    for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
    world.memory.addFamily(user.userId, passengerId, role);
    return { ...user, client: world.as(user) };
  };
  const mother = await family('GUARDIAN');
  const path = (passengerId = ana.id) => `/passengers/${passengerId}/absences`;
  const create = async (body: object, as = mother.client, passengerId = ana.id) => {
    const response = await as.post(path(passengerId), body);
    if (response.status !== 201) throw new Error(JSON.stringify(response.body));
    // Sin viaje en curso no hay nada tarde: el aviso viene vacío (RN-46).
    const { notice, ...absence } = response.body;
    expect(notice).toBeNull();
    return absence;
  };
  const logOf = (id: string) =>
    world.memory.changeLog
      .filter((row) => row.entity === 'absence' && row.entityId === BigInt(id))
      .map(({ action, before, after, passengerId, userId }) => ({ action, before, after, passengerId, userId }));
  return { ...world, route, ana, leo, family, mother, path, create, logOf };
}

describe('ausencias (F-11)', () => {
  it('[F-11] the family says she does not ride today: one day, from the family, in the change log', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TODAY, direction: 'BOTH' });
    expect(created).toEqual({
      id: expect.any(String),
      passengerId: world.ana.id.toString(),
      startDate: TODAY,
      endDate: TODAY,
      direction: 'BOTH',
      source: 'FAMILY',
      createdAt: '2026-12-16T12:00:00.000Z',
    });
    expect((await world.mother.client.get(world.path())).body).toEqual({ absences: [created] });
    expect(world.logOf(created.id)).toEqual([
      {
        action: 'CREATE',
        before: null,
        after: { startDate: TODAY, endDate: TODAY, direction: 'BOTH', source: 'FAMILY' },
        passengerId: world.ana.id,
        userId: world.mother.userId,
      },
    ]);
  });

  it('[R-11] the company marks a range as «No viaja»; the family sees it the same way', async () => {
    const world = await absenceWorld();
    const response = await world.client.post(world.path(), {
      startDate: TOMORROW,
      endDate: '2026-12-20',
      direction: 'RETURN',
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      startDate: TOMORROW,
      endDate: '2026-12-20',
      direction: 'RETURN',
      source: 'COMPANY',
      notice: null,
    });
    expect((await world.mother.client.get(world.path())).body.absences).toEqual([
      { ...response.body, notice: undefined },
    ]);
  });

  it('[F-11] [RN-41] the trip of the day leaves her «No viaja», only in the direction of the absence', async () => {
    const world = await absenceWorld();
    await world.create({ startDate: TODAY, direction: 'RETURN' });
    const leo = await world.create(
      { startDate: TODAY, direction: 'OUTBOUND' },
      (await world.family('GUARDIAN', world.leo.id)).client,
      world.leo.id,
    );
    const trip = (await world.start(world.route.id)).body;
    expect(
      trip.passengers.map(
        (one: { passenger: { firstName: string }; status: string }) => `${one.passenger.firstName} ${one.status}`,
      ),
    ).toEqual(['Ana PENDING', 'Leo NOT_RIDING']);
    expect(leo.direction).toBe('OUTBOUND');
  });

  it('[F-11] a canceled absence no longer counts for the trip', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TODAY, direction: 'BOTH' });
    expect((await world.mother.client.delete(`${world.path()}/${created.id}`)).status).toBe(204);
    const trip = (await world.start(world.route.id)).body;
    expect(trip.passengers.map((one: { status: string }) => one.status)).toEqual(['PENDING', 'PENDING']);
  });

  it('[F-11] from today on, and the day until not before the day from', async () => {
    const world = await absenceWorld();
    const past = await world.mother.client.post(world.path(), { startDate: YESTERDAY, direction: 'BOTH' });
    expect(past.status).toBe(400);
    expect(past.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { startDate: absenceServiceMessages.pastStart },
    });
    const reversed = await world.mother.client.post(world.path(), {
      startDate: TOMORROW,
      endDate: TODAY,
      direction: 'BOTH',
    });
    expect(reversed.status).toBe(400);
    expect(reversed.body.error.fields).toEqual({ endDate: absenceMessages.endBeforeStart });
    const wrong = await world.mother.client.post(world.path(), { startDate: TODAY, direction: 'SOMETIMES' });
    expect(wrong.status).toBe(400);
    expect(Object.keys(wrong.body.error.fields)).toEqual(['direction']);
    expect(
      (await world.mother.client.post(world.path(), { startDate: TODAY, endDate: TODAY, direction: 'OUTBOUND' }))
        .status,
    ).toBe(201);
    expect(world.memory.absences.filter((one) => one.passengerId === world.ana.id)).toHaveLength(1);
  });

  it('[F-11] the list has the ones still to come, closest first, without the canceled or the other children', async () => {
    const world = await absenceWorld();
    world.memory.absences.push(
      { id: 900n, passengerId: world.ana.id, direction: 'BOTH', from: '2026-12-10', to: YESTERDAY },
      { id: 901n, passengerId: world.ana.id, direction: 'BOTH', from: '2026-12-14', to: TODAY },
      { id: 902n, passengerId: world.ana.id, direction: 'BOTH', from: TODAY, to: TODAY, canceledAt: new Date() },
      { id: 903n, passengerId: world.leo.id, direction: 'BOTH', from: TODAY, to: TODAY },
    );
    const later = await world.create({ startDate: '2026-12-21', direction: 'OUTBOUND' });
    const sooner = await world.create({ startDate: TOMORROW, direction: 'RETURN' });
    const { absences } = (await world.mother.client.get(world.path())).body;
    expect(absences.map((one: { id: string }) => one.id)).toEqual(['901', sooner.id, later.id]);
  });

  it('[F-11] a range can be shortened, from today and not before its first day', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TOMORROW, endDate: '2026-12-22', direction: 'BOTH' });
    const at = `${world.path()}/${created.id}`;
    const error = async (endDate: string, message: string) => {
      const response = await world.mother.client.patch(at, { endDate });
      expect(response.status, endDate).toBe(400);
      expect(response.body.error.fields, endDate).toEqual({ endDate: message });
    };
    await error('2026-12-22', absenceServiceMessages.longer);
    await error('2026-12-23', absenceServiceMessages.longer);
    await error(TODAY, absenceServiceMessages.tooShort);

    const shorter = await world.mother.client.patch(at, { endDate: TOMORROW });
    expect(shorter.status).toBe(200);
    expect(shorter.body).toEqual({ ...created, endDate: TOMORROW });
    expect((await world.mother.client.get(world.path())).body.absences).toEqual([shorter.body]);
    expect(world.logOf(created.id)[1]).toEqual({
      action: 'UPDATE',
      before: { startDate: TOMORROW, endDate: '2026-12-22', direction: 'BOTH', source: 'FAMILY' },
      after: { startDate: TOMORROW, endDate: TOMORROW, direction: 'BOTH', source: 'FAMILY' },
      passengerId: world.ana.id,
      userId: world.mother.userId,
    });

    // Uno que ya empezó se puede cortar hasta hoy, no antes.
    world.memory.absences.push({
      id: 910n,
      passengerId: world.ana.id,
      direction: 'BOTH',
      from: YESTERDAY,
      to: TOMORROW,
    });
    expect((await world.mother.client.patch(`${world.path()}/910`, { endDate: YESTERDAY })).body.error.fields).toEqual({
      endDate: absenceServiceMessages.tooShort,
    });
    expect((await world.mother.client.patch(`${world.path()}/910`, { endDate: TODAY })).body.endDate).toBe(TODAY);
  });

  it('[F-11] «Sí viaja» cancels it; one that already started keeps the past days and ends yesterday', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TODAY, endDate: TOMORROW, direction: 'BOTH' });
    expect((await world.mother.client.delete(`${world.path()}/${created.id}`)).status).toBe(204);
    expect((await world.mother.client.get(world.path())).body.absences).toEqual([]);
    expect(world.logOf(created.id)[1]).toEqual({
      action: 'DEACTIVATE',
      before: { startDate: TODAY, endDate: TOMORROW, direction: 'BOTH', source: 'FAMILY' },
      after: null,
      passengerId: world.ana.id,
      userId: world.mother.userId,
    });
    const again = await world.mother.client.delete(`${world.path()}/${created.id}`);
    expect(again.status).toBe(404);
    expect(again.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });

    world.memory.absences.push({
      id: 920n,
      passengerId: world.ana.id,
      direction: 'RETURN',
      from: '2026-12-14',
      to: TOMORROW,
    });
    expect((await world.mother.client.delete(`${world.path()}/920`)).status).toBe(204);
    expect(world.memory.absences.find((one) => one.id === 920n)).toMatchObject({
      from: '2026-12-14',
      to: YESTERDAY,
    });
    expect(world.logOf('920')).toEqual([
      expect.objectContaining({
        action: 'UPDATE',
        after: { startDate: '2026-12-14', endDate: YESTERDAY, direction: 'RETURN', source: 'COMPANY' },
      }),
    ]);
    // Una que ya terminó no se toca.
    world.memory.absences.push({
      id: 921n,
      passengerId: world.ana.id,
      direction: 'BOTH',
      from: '2026-12-14',
      to: YESTERDAY,
    });
    expect((await world.mother.client.delete(`${world.path()}/921`)).status).toBe(404);
    expect((await world.mother.client.patch(`${world.path()}/921`, { endDate: '2026-12-14' })).status).toBe(404);
  });

  it('[F-11] [RN-25] the authorized and the driver of her route see them; neither changes them', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TODAY, direction: 'BOTH' });
    const grandmother = await world.family('AUTHORIZED');
    // Ana también está en un borrador sin conductor: no cambia nada.
    const draft = await world.draft({ roundTrip: false, name: 'Borrador' });
    await world.assign(draft.id, [world.ana.id]);
    expect((await world.mother.client.get(world.path())).body.absences).toEqual([created]);
    expect((await grandmother.client.get(world.path())).body.absences).toEqual([created]);
    expect((await world.driverClient.get(world.path())).body.absences).toEqual([created]);
    expect((await grandmother.client.post(world.path(), { startDate: TODAY, direction: 'BOTH' })).status).toBe(403);
    expect((await world.driverClient.delete(`${world.path()}/${created.id}`)).status).toBe(403);
  });

  it('[RN-26] [RN-08] another family, another driver or another company does not reach her: 404', async () => {
    const world = await absenceWorld();
    const created = await world.create({ startDate: TODAY, direction: 'BOTH' });
    const leoMother = await world.family('GUARDIAN', world.leo.id);
    const otherDriver = world.as(await world.userWith(['DRIVER']));
    for (const [who, client] of [
      ['family', leoMother.client],
      ['driver', otherDriver],
    ] as const) {
      expect((await client.get(world.path())).status, who).toBe(404);
    }
    for (const request of [
      leoMother.client.post(world.path(), { startDate: TODAY, direction: 'BOTH' }),
      leoMother.client.patch(`${world.path()}/${created.id}`, { endDate: TODAY }),
      leoMother.client.delete(`${world.path()}/${created.id}`),
      // La de Ana por el camino de Leo tampoco.
      leoMother.client.delete(`${world.path(world.leo.id)}/${created.id}`),
    ]) {
      expect((await request).status).toBe(404);
    }
    const stranger = world.as(await world.userWith(['ADMIN'], world.other.id));
    expect((await stranger.get(world.path())).status).toBe(404);
  });

  it('[F-11] a deactivated passenger cannot get new absences', async () => {
    const world = await absenceWorld();
    world.memory.passengers.find((one) => one.id === world.ana.id)!.status = 'INACTIVE';
    const response = await world.client.post(world.path(), { startDate: TODAY, direction: 'BOTH' });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PASSENGER_INACTIVE');
  });
});
