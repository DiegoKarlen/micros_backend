import { absenceMessages, type Trip } from '@micros/shared';
import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { weeklyPlanMessages } from '../src/services/weekly-plan.service';
import { summary, TODAY, tripWorld } from './helpers/trips';

const TOMORROW = '2026-12-17';
const YESTERDAY = '2026-12-15';

/** Ana y Leo van en la ida del conductor; la mamá de Ana es su responsable y tiene la casa de la abuela. */
async function byDateWorld() {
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
  const granny = world.memory.addAddress(ana.familyId, {
    shortName: 'Abuela',
    addressLine: 'Calle Abuela',
    lat: -34.9,
    lng: -56.15,
  });
  const path = (passengerId = ana.id) => `/passengers/${passengerId}/addresses-by-date`;
  const create = async (body: object, as = mother.client, passengerId = ana.id) => {
    const response = await as.post(path(passengerId), { addressId: granny.id.toString(), ...body });
    if (response.status !== 201) throw new Error(JSON.stringify(response.body));
    return response.body as { changes: { id: string; date: string; direction: string }[]; notice: string | null };
  };
  const list = async (as = mother.client) => (await as.get(path())).body.changes;
  const days = (changes: { date: string; direction: string }[]) => changes.map((one) => `${one.date} ${one.direction}`);
  const logOf = (id: string) =>
    world.memory.changeLog
      .filter((row) => row.entity === 'address_by_date' && row.entityId === BigInt(id))
      .map(({ action, before, after, passengerId, userId }) => ({ action, before, after, passengerId, userId }));
  return { ...world, route, ana, leo, family, mother, granny, path, create, list, days, logOf };
}

describe('domicilio para una fecha (F-19, RN-27)', () => {
  it('[F-19] the family picks another accepted address for one day, without approval, in the change log', async () => {
    const world = await byDateWorld();
    const { changes, notice } = await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' });
    expect(notice).toBeNull();
    expect(changes).toEqual([
      {
        id: expect.any(String),
        passengerId: world.ana.id.toString(),
        date: TOMORROW,
        direction: 'OUTBOUND',
        address: { id: world.granny.id.toString(), shortName: 'Abuela', addressLine: 'Calle Abuela' },
        createdAt: '2026-12-16T12:00:00.000Z',
      },
    ]);
    expect(await world.list()).toEqual(changes);
    expect(world.logOf(changes[0]!.id)).toEqual([
      {
        action: 'CREATE',
        before: null,
        after: { date: TOMORROW, direction: 'OUTBOUND', addressId: world.granny.id.toString() },
        passengerId: world.ana.id,
        userId: world.mother.userId,
      },
    ]);
  });

  it('[F-19] [RN-27] [V-02] the trip of that day picks her up at that address, only in that direction', async () => {
    const world = await byDateWorld();
    await world.create({ startDate: TODAY, direction: 'OUTBOUND' });
    const trip: Trip = (await world.start(world.route.id)).body;
    // Ese día no pasa por su casa: la parada es la de la abuela, en su lugar del camino.
    expect(summary(trip).passengers).toEqual(['Leo Casa B → Escuela PENDING', 'Ana Abuela → Escuela PENDING']);
    expect(trip.stops.map((one) => one.name)).toEqual(['Casa B', 'Abuela', 'Escuela']);
    // La vuelta de otro día no cambia nada hoy.
    const other = await byDateWorld();
    await other.create({ startDate: TODAY, direction: 'RETURN' });
    const unchanged: Trip = (await other.start(other.route.id)).body;
    expect(summary(unchanged).passengers[0]).toBe('Ana Casa A → Escuela PENDING');
  });

  it('[F-19] a range in both directions is one change per day and direction, by date and the outbound first', async () => {
    const world = await byDateWorld();
    const { changes, notice } = await world.create({ startDate: TOMORROW, endDate: '2026-12-18', direction: 'BOTH' });
    expect(notice).toBeNull();
    expect(world.days(changes)).toEqual([
      `${TOMORROW} OUTBOUND`,
      `${TOMORROW} RETURN`,
      '2026-12-18 OUTBOUND',
      '2026-12-18 RETURN',
    ]);
    expect(world.days(await world.list())).toEqual(world.days(changes));
  });

  it('[F-19] a new change for the same day and direction replaces the one before', async () => {
    const world = await byDateWorld();
    const aunt = world.memory.addAddress(world.ana.familyId, { shortName: 'Tía', addressLine: 'Calle Tía' });
    const first = (await world.create({ startDate: TOMORROW, endDate: '2026-12-18', direction: 'OUTBOUND' })).changes;
    const second = (await world.create({ startDate: TOMORROW, direction: 'BOTH', addressId: aunt.id.toString() }))
      .changes;
    const seen = (await world.list()).map(
      (one: { date: string; direction: string; address: { shortName: string } }) =>
        `${one.date} ${one.direction} ${one.address.shortName}`,
    );
    expect(seen).toEqual([`${TOMORROW} OUTBOUND Tía`, `${TOMORROW} RETURN Tía`, '2026-12-18 OUTBOUND Abuela']);
    expect(world.logOf(first[0]!.id)[1]).toEqual({
      action: 'DEACTIVATE',
      before: { date: TOMORROW, direction: 'OUTBOUND', addressId: world.granny.id.toString() },
      after: null,
      passengerId: world.ana.id,
      userId: world.mother.userId,
    });
    expect(world.logOf(first[0]!.id)).toHaveLength(2);
    expect(world.logOf(first[1]!.id)).toHaveLength(1);
    expect(second).toHaveLength(2);
    // Solo la ida: la vuelta de ese día queda como estaba.
    await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' });
    expect(world.logOf(second[1]!.id)).toHaveLength(1);
    expect(
      (await world.list()).map(
        (one: { date: string; direction: string; address: { shortName: string } }) =>
          `${one.direction} ${one.address.shortName}`,
      ),
    ).toEqual(['OUTBOUND Abuela', 'RETURN Tía', 'OUTBOUND Abuela']);
  });

  it('[F-19] from today on, with an accepted address of her own family', async () => {
    const world = await byDateWorld();
    const error = async (body: object, field: string, message: string) => {
      const response = await world.mother.client.post(world.path(), {
        startDate: TOMORROW,
        direction: 'OUTBOUND',
        addressId: world.granny.id.toString(),
        ...body,
      });
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error, JSON.stringify(body)).toEqual({
        code: 'VALIDATION_ERROR',
        message: messages.validation,
        fields: { [field]: message },
      });
    };
    await error({ startDate: YESTERDAY }, 'startDate', weeklyPlanMessages.pastStart);
    await error({ endDate: TODAY }, 'endDate', absenceMessages.endBeforeStart);
    const pending = world.memory.addAddress(world.ana.familyId, { status: 'PENDING' });
    const rejected = world.memory.addAddress(world.ana.familyId, { status: 'REJECTED' });
    const gone = world.memory.addAddress(world.ana.familyId, { active: false });
    for (const address of [pending, rejected, gone, world.leo.address]) {
      await error({ addressId: address.id.toString() }, 'addressId', weeklyPlanMessages.address);
    }
    await error({ addressId: '987654' }, 'addressId', weeklyPlanMessages.address);
    expect(await world.list()).toEqual([]);
    // Hoy, con el viaje sin empezar, sí.
    expect(world.days((await world.create({ startDate: TODAY, direction: 'OUTBOUND' })).changes)).toEqual([
      `${TODAY} OUTBOUND`,
    ]);
  });

  it('[F-19] once the trip of the day started, today stays as it was; the other days still change', async () => {
    const world = await byDateWorld();
    expect((await world.start(world.route.id)).status).toBe(201);
    const late = await world.mother.client.post(world.path(), {
      startDate: TODAY,
      direction: 'OUTBOUND',
      addressId: world.granny.id.toString(),
    });
    expect(late.status).toBe(409);
    expect(late.body.error).toEqual({ code: 'ADDRESS_BY_DATE_TOO_LATE', message: weeklyPlanMessages.tooLate });
    expect(await world.list()).toEqual([]);

    // La vuelta de hoy todavía no salió: ese sentido sí cambia.
    const both = await world.create({ startDate: TODAY, direction: 'BOTH' });
    expect(both.notice).toBe(weeklyPlanMessages.lateToday);
    expect(world.days(both.changes)).toEqual([`${TODAY} RETURN`]);

    // Otro día no depende del viaje de hoy.
    const later = await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' });
    expect(later.notice).toBeNull();
    expect(world.days(later.changes)).toEqual([`${TOMORROW} OUTBOUND`]);

    const range = await world.create({ startDate: TODAY, endDate: TOMORROW, direction: 'OUTBOUND' });
    expect(range.notice).toBe(weeklyPlanMessages.lateToday);
    expect(world.days(range.changes)).toEqual([`${TOMORROW} OUTBOUND`]);
  });

  it('[F-19] it is canceled until the trip of that day starts', async () => {
    const world = await byDateWorld();
    const [outbound, back] = (await world.create({ startDate: TODAY, direction: 'BOTH' })).changes.map((one) => one.id);
    const later = (await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' })).changes[0]!;
    expect((await world.mother.client.delete(`${world.path()}/${later.id}`)).status).toBe(204);
    expect(world.logOf(later.id)[1]).toEqual({
      action: 'DEACTIVATE',
      before: { date: TOMORROW, direction: 'OUTBOUND', addressId: world.granny.id.toString() },
      after: null,
      passengerId: world.ana.id,
      userId: world.mother.userId,
    });
    const again = await world.mother.client.delete(`${world.path()}/${later.id}`);
    expect(again.status).toBe(404);
    expect(again.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });

    expect((await world.start(world.route.id)).status).toBe(201);
    const late = await world.mother.client.delete(`${world.path()}/${outbound}`);
    expect(late.status).toBe(409);
    expect(late.body.error).toEqual({ code: 'ADDRESS_BY_DATE_TOO_LATE', message: weeklyPlanMessages.tooLate });
    // La vuelta de hoy no empezó, y la ida de mañana tampoco.
    expect((await world.mother.client.delete(`${world.path()}/${back}`)).status).toBe(204);
    const tomorrow = (await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' })).changes[0]!;
    expect((await world.mother.client.delete(`${world.path()}/${tomorrow.id}`)).status).toBe(204);
    expect(world.days(await world.list())).toEqual([`${TODAY} OUTBOUND`]);

    // Uno de un día que ya pasó no aparece ni se cancela.
    world.memory.addressesByDate.push({
      id: 950n,
      passengerId: world.ana.id,
      addressId: world.granny.id,
      date: YESTERDAY,
      direction: 'OUTBOUND',
      canceled: false,
    });
    expect((await world.mother.client.delete(`${world.path()}/950`)).status).toBe(404);
    expect(world.days(await world.list())).toEqual([`${TODAY} OUTBOUND`]);
  });

  it('[F-19] [RN-25] the company and the driver of her route see them; only the family changes them', async () => {
    const world = await byDateWorld();
    const { changes } = await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' });
    const grandmother = await world.family('AUTHORIZED');
    expect(await world.list(world.client)).toEqual(changes);
    expect(await world.list(world.driverClient)).toEqual(changes);
    expect((await grandmother.client.get(world.path())).status).toBe(403);
    const body = { startDate: TOMORROW, direction: 'RETURN', addressId: world.granny.id.toString() };
    expect((await world.client.post(world.path(), body)).status).toBe(403);
    expect((await world.driverClient.post(world.path(), body)).status).toBe(403);
    expect((await world.client.delete(`${world.path()}/${changes[0]!.id}`)).status).toBe(403);
  });

  it('[RN-26] [RN-08] another family, another driver or another company does not reach her: 404', async () => {
    const world = await byDateWorld();
    const { changes } = await world.create({ startDate: TOMORROW, direction: 'OUTBOUND' });
    const leoMother = await world.family('GUARDIAN', world.leo.id);
    // Otro conductor, aunque Ana esté en un borrador sin conductor.
    const otherDriver = world.as(await world.userWith(['DRIVER']));
    const draft = await world.draft({ roundTrip: false, name: 'Borrador' });
    await world.assign(draft.id, [world.ana.id]);
    expect((await leoMother.client.get(world.path())).status).toBe(404);
    expect((await otherDriver.get(world.path())).status).toBe(404);
    for (const request of [
      leoMother.client.post(world.path(), { startDate: TOMORROW, direction: 'BOTH', addressId: '1' }),
      leoMother.client.delete(`${world.path()}/${changes[0]!.id}`),
      // El de Ana por el camino de Leo tampoco.
      leoMother.client.delete(`${world.path(world.leo.id)}/${changes[0]!.id}`),
    ]) {
      expect((await request).status).toBe(404);
    }
    const stranger = world.as(await world.userWith(['ADMIN'], world.other.id));
    expect((await stranger.get(world.path())).status).toBe(404);
    expect(await world.list()).toEqual(changes);
  });

  it('[F-19] a deactivated passenger cannot get new changes', async () => {
    const world = await byDateWorld();
    world.memory.passengers.find((one) => one.id === world.ana.id)!.status = 'INACTIVE';
    const response = await world.mother.client.post(world.path(), {
      startDate: TOMORROW,
      direction: 'BOTH',
      addressId: world.granny.id.toString(),
    });
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PASSENGER_INACTIVE');
  });
});
