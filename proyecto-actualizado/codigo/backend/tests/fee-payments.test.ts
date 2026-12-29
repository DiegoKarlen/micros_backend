import { describe, expect, it } from 'vitest';
import { messages } from '../src/lib/errors';
import { DEFAULT_FEE_SETTINGS, feeMessages } from '../src/services/fee.service';
import { permissionMessages } from '../src/services/permission.service';
import { companyWorld } from './helpers/companies';

type Permission = 'NONE' | 'VIEW' | 'VIEW_AND_RECORD';

/**
 * Hoy es el 16/12. Ana (activa desde el 20/11) y Leo (todavía sin activar) son hermanos; Ana va en el
 * recorrido del conductor. El módulo está prendido desde octubre y vence el 10 de cada mes.
 */
async function feeWorld(driverPermission: Permission = 'VIEW_AND_RECORD') {
  const world = companyWorld();
  const { memory } = world;
  const scope = { companyId: world.company.id };
  const [admin, driver, guardian, authorized] = [
    await world.userWith(['ADMIN']),
    await world.userWith(['DRIVER']),
    await world.userWith(['GUARDIAN']),
    await world.userWith(['AUTHORIZED']),
  ];
  const enable = (permission: Permission, enabled = true) =>
    memory.repositories.fees.saveSettings(scope, {
      enabled,
      enabledOn: '2026-10-01',
      settings: { ...DEFAULT_FEE_SETTINGS, driverPermission: permission },
    });
  await enable(driverPermission);
  const ana = memory.addPassenger(world.company.id, {
    firstName: 'Ana',
    lastName: 'López',
    status: 'READY',
    activatedAt: new Date('2026-11-20T15:00:00Z'),
  });
  const familyId = ana.familyId;
  const leo = memory.addPassenger(world.company.id, { firstName: 'Leo', lastName: 'López', familyId });
  memory.addFamily(guardian.userId, ana.id);
  memory.addFamily(authorized.userId, ana.id, 'AUTHORIZED');
  memory.assign(ana.id, null, memory.addRoute(world.company.id, driver.userId, 'Ida').id);

  const as = (user: { token: string }) => world.bearer(user.token);
  const fees = {
    get: (user = admin, id: bigint = familyId) => world.api().get(`/api/v1/fees/families/${id}`).set(as(user)),
    patch: (body: object, user = admin, id: bigint = familyId) =>
      world.api().patch(`/api/v1/fees/families/${id}`).set(as(user)).send(body),
    pay: (body: object = {}, user = admin, id: bigint = familyId) =>
      world.api().post(`/api/v1/fees/families/${id}/payments`).set(as(user)).send(body),
    undo: (paymentId: string, user = admin) => world.api().delete(`/api/v1/fees/payments/${paymentId}`).set(as(user)),
  };
  return { ...world, scope, admin, driver, guardian, authorized, ana, leo, familyId, enable, fees };
}

const person = (user: { userId: bigint }, world: Awaited<ReturnType<typeof feeWorld>>) => {
  const found = world.memory.users.find((one) => one.id === user.userId)!;
  return { id: user.userId.toString(), firstName: found.firstName, lastName: found.lastName };
};

describe('cuota de una familia (C-02, C-03, C-04, C-09, C-10)', () => {
  it('[C-03] [C-09] [D-51] owes from the month of the first active child, paid in advance: November is overdue', async () => {
    const world = await feeWorld();
    const response = await world.fees.get();
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      family: { id: world.familyId.toString(), name: expect.any(String) },
      passengers: [{ id: world.ana.id.toString(), firstName: 'Ana', lastName: 'López' }],
      dueDay: 10,
      customDueDay: null,
      status: 'OVERDUE',
      owedSince: '2026-11',
      next: { month: '2026-11', dueDate: '2026-11-10' },
      payments: [],
    });
  });

  it('[C-04] [C-10] each payment marks the oldest unpaid month, with today, the note and who did it', async () => {
    const world = await feeWorld();
    const first = await world.fees.pay({ note: '  Efectivo  ' });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'OVERDUE', owedSince: '2026-12', next: { month: '2026-12' } });
    expect(first.body.payments).toEqual([
      {
        id: expect.any(String),
        month: '2026-11',
        paidOn: '2026-12-16',
        note: 'Efectivo',
        recordedBy: person(world.admin, world),
        createdAt: '2026-12-16T12:00:00.000Z',
        undoneAt: null,
      },
    ]);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.admin.userId,
      entity: 'fee_payment',
      entityId: BigInt(first.body.payments[0].id),
      action: 'CREATE',
      after: { familyId: world.familyId.toString(), month: '2026-11', paidOn: '2026-12-16', note: 'Efectivo' },
    });

    // Diciembre: al día hasta que se acerca el vencimiento de enero (3 días antes).
    const second = await world.fees.pay({ note: '   ' });
    expect(second.body).toMatchObject({
      status: 'UP_TO_DATE',
      owedSince: null,
      next: { month: '2027-01', dueDate: '2027-01-10' },
    });
    expect(second.body.payments.map((one: { month: string; note: string | null }) => [one.month, one.note])).toEqual([
      ['2026-12', null],
      ['2026-11', 'Efectivo'],
    ]);
    // Por adelantado: enero.
    expect((await world.fees.pay()).body.next).toEqual({ month: '2027-02', dueDate: '2027-02-10' });
    const tooLong = await world.fees.pay({ note: 'x'.repeat(256) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.fields).toEqual({ note: 'La nota puede tener hasta 255 letras.' });
  });

  it('[C-04] undoing a payment owes that month again; repeating it changes nothing', async () => {
    const world = await feeWorld();
    const november = (await world.fees.pay()).body.payments[0].id as string;
    await world.fees.pay();
    const undone = await world.fees.undo(november);
    expect(undone.status).toBe(200);
    expect(undone.body).toMatchObject({ status: 'OVERDUE', owedSince: '2026-11', next: { month: '2026-11' } });
    expect(
      undone.body.payments.map((one: { month: string; undoneAt: string | null }) => [one.month, one.undoneAt]),
    ).toEqual([
      ['2026-12', null],
      ['2026-11', '2026-12-16T12:00:00.000Z'],
    ]);
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      userId: world.admin.userId,
      entity: 'fee_payment',
      entityId: BigInt(november),
      action: 'DEACTIVATE',
      before: { familyId: world.familyId.toString(), month: '2026-11', paidOn: '2026-12-16', note: null },
    });
    const logged = world.memory.changeLog.length;
    expect((await world.fees.undo(november)).body).toEqual(undone.body);
    expect(world.memory.changeLog).toHaveLength(logged);
    // El próximo pago vuelve a marcar noviembre.
    expect((await world.fees.pay()).body.payments[0].month).toBe('2026-11');
    expect((await world.fees.undo('987654')).status).toBe(404);
  });

  it('[C-02] a due day of its own moves its due dates; null goes back to the company one', async () => {
    const world = await feeWorld();
    const own = await world.fees.patch({ dueDay: 20 });
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ dueDay: 20, customDueDay: 20, next: { month: '2026-11', dueDate: '2026-11-20' } });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      entity: 'family',
      entityId: world.familyId,
      action: 'UPDATE',
      before: { feeDueDay: null },
      after: { feeDueDay: 20 },
    });
    const logged = world.memory.changeLog.length;
    expect((await world.fees.patch({ dueDay: 20 })).status).toBe(200);
    expect(world.memory.changeLog).toHaveLength(logged);
    // Con noviembre pagado, diciembre vence el 20: el 16 está al día (el aviso previo empieza el 17).
    await world.fees.pay();
    expect((await world.fees.get()).body).toMatchObject({ status: 'UP_TO_DATE', next: { dueDate: '2026-12-20' } });
    expect((await world.fees.patch({ dueDay: null })).body).toMatchObject({ dueDay: 10, customDueDay: null });
    const wrong = await world.fees.patch({ dueDay: 29 });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toEqual({
      code: 'VALIDATION_ERROR',
      message: messages.validation,
      fields: { dueDay: 'Elegí un día del 1 al 28.' },
    });
  });

  it('[C-03] the warning days of the company say when it is due soon', async () => {
    const world = await feeWorld();
    await world.fees.pay();
    await world.fees.patch({ dueDay: 19 });
    expect((await world.fees.get()).body.status).toBe('DUE_SOON');
    await world.fees.patch({ dueDay: 20 });
    expect((await world.fees.get()).body.status).toBe('UP_TO_DATE');
  });

  it('[RN-62] without active children it owes nothing and no payment can be recorded', async () => {
    const world = await feeWorld();
    world.ana.deactivatedAt = new Date('2026-12-01T12:00:00Z');
    const response = await world.fees.get();
    expect(response.body).toMatchObject({ passengers: [], status: null, owedSince: null, next: null, payments: [] });
    const refused = await world.fees.pay();
    expect(refused.status).toBe(409);
    expect(refused.body.error).toEqual({ code: 'FEE_NOT_STARTED', message: feeMessages.notStarted });
    // Vuelve Leo: debe desde que tuvo su primer chico activo, noviembre.
    world.leo.activatedAt = new Date('2026-12-05T12:00:00Z');
    expect((await world.fees.get()).body).toMatchObject({
      passengers: [{ firstName: 'Leo' }],
      owedSince: '2026-11',
    });
  });
});

describe('mensualidades desde que se prende el módulo (D-51)', () => {
  it('[D-51] [C-01] the families already active owe from the first due date after turning it on; turning it off and on again does not change it', async () => {
    const world = await feeWorld();
    await world.memory.repositories.fees.saveSettings(world.scope, {
      enabled: false,
      enabledOn: null,
      settings: DEFAULT_FEE_SETTINGS,
    });
    const settings = { enabled: true, ...DEFAULT_FEE_SETTINGS };
    expect(
      (await world.api().put('/api/v1/fees/settings').set(world.bearer(world.admin.token)).send(settings)).status,
    ).toBe(200);
    expect((await world.memory.repositories.fees.settings(world.scope)).enabledOn).toBe('2026-12-16');
    // Hoy es el 16: el vencimiento de diciembre ya pasó, así que el primero es enero.
    expect((await world.fees.get()).body).toMatchObject({
      status: 'UP_TO_DATE',
      owedSince: null,
      next: { month: '2027-01', dueDate: '2027-01-10' },
    });
    // Con vencimiento el 20, diciembre todavía viene después de prenderlo.
    await world.fees.patch({ dueDay: 20 });
    expect((await world.fees.get()).body.next).toEqual({ month: '2026-12', dueDate: '2026-12-20' });

    world.clock.advance(20 * 24 * 60 * 60 * 1000);
    const put = (enabled: boolean) =>
      world
        .api()
        .put('/api/v1/fees/settings')
        .set(world.bearer(world.admin.token))
        .send({ ...settings, enabled });
    await put(false);
    await put(true);
    expect((await world.memory.repositories.fees.settings(world.scope)).enabledOn).toBe('2026-12-16');
  });
});

describe('desde cuándo debe (D-51)', () => {
  it('[D-51] turned on the very due day, that month is owed', async () => {
    const world = await feeWorld();
    const settings = { ...DEFAULT_FEE_SETTINGS, driverPermission: 'VIEW_AND_RECORD' as const };
    const turnOn = (enabledOn: string) =>
      world.memory.repositories.fees.saveSettings(world.scope, { enabled: true, enabledOn, settings });
    await turnOn('2026-12-10');
    expect((await world.fees.get()).body).toMatchObject({ owedSince: '2026-12', next: { month: '2026-12' } });
    await turnOn('2026-12-11');
    expect((await world.fees.get()).body).toMatchObject({ status: 'UP_TO_DATE', next: { month: '2027-01' } });
  });

  it('[D-51] [C-03] counts from the child activated first, whatever the order of the children', async () => {
    const world = await feeWorld();
    // Zoe va después de Ana en la lista, pero se activó antes.
    world.memory.addPassenger(world.company.id, {
      firstName: 'Zoe',
      familyId: world.familyId,
      status: 'READY',
      activatedAt: new Date('2026-10-20T15:00:00Z'),
    });
    expect((await world.fees.get()).body).toMatchObject({ owedSince: '2026-10', next: { month: '2026-10' } });
  });
});

describe('quién ve y registra cuotas (C-01, C-09, C-12, RN-63)', () => {
  it('[C-12] the driver sees and records only what the company allowed, and only for the families of his routes', async () => {
    const world = await feeWorld('NONE');
    const forbidden = await world.fees.get(world.driver);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error).toEqual({ code: 'FORBIDDEN', message: permissionMessages.forbidden });

    await world.enable('VIEW');
    expect((await world.fees.get(world.driver)).body.status).toBe('OVERDUE');
    expect((await world.fees.pay({}, world.driver)).status).toBe(403);

    await world.enable('VIEW_AND_RECORD');
    const paid = await world.fees.pay({}, world.driver);
    expect(paid.status).toBe(201);
    expect(paid.body.payments[0].recordedBy).toEqual(person(world.driver, world));
    expect((await world.fees.undo(paid.body.payments[0].id, world.driver)).status).toBe(200);
    // El que registró la empresa, no.
    const byAdmin = (await world.fees.pay()).body.payments[0].id;
    const refused = await world.fees.undo(byAdmin, world.driver);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({ code: 'FORBIDDEN', message: feeMessages.othersPayment });

    // Una familia que no va en sus recorridos no existe para él (RN-25).
    const other = world.memory.addPassenger(world.company.id, { activatedAt: new Date('2026-11-01T12:00:00Z') });
    expect((await world.fees.get(world.driver, other.familyId)).status).toBe(404);
    expect((await world.fees.pay({}, world.driver, other.familyId)).status).toBe(404);
    expect((await world.fees.patch({ dueDay: 5 }, world.driver)).status).toBe(403);
    // Ni la de un chico que va con otro conductor, ni en un recorrido sin conductor.
    const otherDriver = await world.userWith(['DRIVER']);
    world.memory.assign(other.id, null, world.memory.addRoute(world.company.id, otherDriver.userId, 'Ida').id);
    world.memory.assign(other.id, null, world.memory.addRoute(world.company.id, null, 'Vuelta').id);
    expect((await world.fees.get(world.driver, other.familyId)).status).toBe(404);
    expect((await world.fees.get(otherDriver, other.familyId)).status).toBe(200);
  });

  it('[C-12] with VIEW the driver cannot undo even what he recorded before', async () => {
    const world = await feeWorld();
    const paid = (await world.fees.pay({}, world.driver)).body.payments[0].id as string;
    await world.enable('VIEW');
    const refused = await world.fees.undo(paid, world.driver);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toEqual({ code: 'FORBIDDEN', message: permissionMessages.forbidden });
    expect((await world.fees.get()).body.payments[0].undoneAt).toBeNull();
  });

  it('[C-09] [RN-63] the guardian sees the fee of his own family, only his children; the authorized person sees nothing', async () => {
    const world = await feeWorld();
    world.memory.addFamily(world.guardian.userId, world.leo.id);
    world.leo.activatedAt = new Date('2026-12-01T12:00:00Z');
    const stranger = world.memory.addPassenger(world.company.id, {
      firstName: 'Sol',
      familyId: world.familyId,
      activatedAt: new Date('2026-12-01T12:00:00Z'),
    });
    const mine = await world.fees.get(world.guardian);
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ status: 'OVERDUE', owedSince: '2026-11' });
    expect(mine.body.passengers.map((one: { firstName: string }) => one.firstName)).toEqual(['Ana', 'Leo']);
    expect(mine.body.passengers.map((one: { id: string }) => one.id)).not.toContain(stranger.id.toString());
    expect((await world.fees.pay({}, world.guardian)).status).toBe(403);
    expect((await world.fees.get(world.authorized)).status).toBe(403);
    const another = await world.userWith(['GUARDIAN']);
    world.memory.addFamily(another.userId, world.memory.addPassenger(world.company.id).id);
    expect((await world.fees.get(another)).status).toBe(404);
  });

  it('[C-01] [RN-60] turned off, nobody reaches the fees, and turning it on again keeps everything', async () => {
    const world = await feeWorld();
    const payment = (await world.fees.pay()).body.payments[0].id as string;
    await world.enable('VIEW_AND_RECORD', false);
    for (const response of [
      await world.fees.get(),
      await world.fees.get(world.guardian),
      await world.fees.patch({ dueDay: 5 }),
      await world.fees.pay(),
      await world.fees.undo(payment),
    ]) {
      expect(response.status).toBe(404);
      expect(response.body.error).toEqual({ code: 'NOT_FOUND', message: messages.notFound });
    }
    await world.enable('VIEW_AND_RECORD');
    expect((await world.fees.get()).body.payments.map((one: { id: string }) => one.id)).toEqual([payment]);
  });

  it('[RN-08] another company does not reach the family nor its payments', async () => {
    const world = await feeWorld();
    const payment = (await world.fees.pay()).body.payments[0].id as string;
    const stranger = await world.userWith(['ADMIN'], world.other.id);
    await world.memory.repositories.fees.saveSettings(
      { companyId: world.other.id },
      { enabled: true, enabledOn: '2026-10-01', settings: DEFAULT_FEE_SETTINGS },
    );
    expect((await world.fees.get(stranger)).status).toBe(404);
    expect((await world.fees.pay({}, stranger)).status).toBe(404);
    expect((await world.fees.patch({ dueDay: 5 }, stranger)).status).toBe(404);
    expect((await world.fees.undo(payment, stranger)).status).toBe(404);
    expect((await world.fees.get()).body.payments).toHaveLength(1);
  });
});
