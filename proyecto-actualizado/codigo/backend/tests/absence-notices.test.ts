import { describe, expect, it } from 'vitest';
import { daysText } from '../src/services/absence.service';
import { TODAY, tripWorld } from './helpers/trips';

/** Ana va en la ida del conductor; su mamá avisa las ausencias. */
async function absenceNoticeWorld() {
  const world = await tripWorld();
  const route = await world.activeRoute([['Ana', 'A']]);
  const ana = route.children[0]!;
  const user = await world.userWith(['GUARDIAN']);
  for (const link of world.memory.familyRoles.filter((one) => one.userId === user.userId)) link.active = false;
  world.memory.addFamily(user.userId, ana.id, 'GUARDIAN');
  const mother = world.as(user);
  const path = `/passengers/${ana.id}/absences`;
  const notices = () => world.memory.notifications.map((one) => [one.userId, one.type, one.title, one.body]);
  const stored = () => world.memory.routes.find((one) => one.id === BigInt(route.id))!;
  return { ...world, route, ana, mother, path, notices, stored };
}

describe('aviso de ausencia al conductor (N-08, RN-46)', () => {
  it('[N-08] the driver of the route hears that she does not ride, with her name and when', async () => {
    const world = await absenceNoticeWorld();
    expect((await world.mother.post(world.path, { startDate: TODAY, direction: 'BOTH' })).status).toBe(201);
    expect(world.notices()).toEqual([[world.driver.userId, 'ABSENCE', 'Ana no viaja hoy', 'Ida escuela']]);
    expect(world.memory.notifications[0]).toMatchObject({
      passengerId: world.ana.id,
      tripId: null,
      data: { passengerId: world.ana.id.toString(), routeId: world.route.id },
    });
    await world.mother.post(world.path, { startDate: '2026-12-17', endDate: '2026-12-20', direction: 'OUTBOUND' });
    expect(world.notices()[1]).toEqual([
      world.driver.userId,
      'ABSENCE',
      'Ana no viaja del 17/12 al 20/12',
      'Ida escuela',
    ]);
  });

  it('[N-08] [RN-46] and also when the family cancels it: «sí viaja», from today on', async () => {
    const world = await absenceNoticeWorld();
    const created = await world.mother.post(world.path, { startDate: '2026-12-17', direction: 'BOTH' });
    world.memory.notifications.length = 0;
    expect((await world.mother.delete(`${world.path}/${created.body.id}`)).status).toBe(204);
    expect(world.notices()).toEqual([[world.driver.userId, 'ABSENCE', 'Ana sí viaja mañana', 'Ida escuela']]);

    // Una que ya había empezado: lo que queda, desde hoy.
    world.memory.notifications.length = 0;
    const range = await world.mother.post(world.path, { startDate: TODAY, endDate: '2026-12-22', direction: 'BOTH' });
    world.memory.absences.find((one) => one.id === BigInt(range.body.id))!.from = '2026-12-14';
    world.memory.notifications.length = 0;
    await world.mother.delete(`${world.path}/${range.body.id}`);
    expect(world.notices()).toEqual([
      [world.driver.userId, 'ABSENCE', 'Ana sí viaja del 16/12 al 22/12', 'Ida escuela'],
    ]);
  });

  it('[N-08] only to the routes it touches: right direction, active and with a driver', async () => {
    const world = await absenceNoticeWorld();
    await world.mother.post(world.path, { startDate: TODAY, direction: 'RETURN' });
    expect(world.notices()).toEqual([]);
    world.stored().status = 'INACTIVE';
    await world.mother.post(world.path, { startDate: '2026-12-18', direction: 'OUTBOUND' });
    expect(world.notices()).toEqual([]);
    world.stored().status = 'ACTIVE';
    world.stored().driverId = null;
    await world.mother.post(world.path, { startDate: '2026-12-19', direction: 'BOTH' });
    expect(world.notices()).toEqual([]);
  });

  it('[N-08] says the days in plain words', () => {
    expect(daysText(TODAY, TODAY, TODAY)).toBe('hoy');
    expect(daysText('2026-12-17', '2026-12-17', TODAY)).toBe('mañana');
    expect(daysText('2026-12-18', '2026-12-18', TODAY)).toBe('el 18/12');
    expect(daysText('2026-12-31', '2027-01-04', TODAY)).toBe('del 31/12 al 04/01');
  });
});
