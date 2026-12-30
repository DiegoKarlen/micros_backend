import { describe, expect, it } from 'vitest';
import { createJobs } from '../src/jobs';
import { feeNoticeTexts } from '../src/lib/fees';
import { DEFAULT_FEE_SETTINGS } from '../src/services/fee.service';
import { testConfig } from './helpers/app';
import { companyWorld } from './helpers/companies';

const DAY = 24 * 60 * 60_000;

/**
 * Hoy es miércoles 16/12, 9:00 en Montevideo. Ana está activa desde el 20/11 y debe noviembre (vencido
 * el 10/11) y diciembre. Su familia tiene una responsable y un autorizado. Valores de base: vence el
 * 10, avisa 3 días antes y el día del vencimiento, repite cada 3 días, a las 9:00.
 */
async function reminderWorld(settings: Partial<typeof DEFAULT_FEE_SETTINGS> = {}) {
  const world = companyWorld();
  const { memory } = world;
  const scope = { companyId: world.company.id };
  const [admin, guardian, authorized] = [
    await world.userWith(['ADMIN']),
    await world.userWith(['GUARDIAN']),
    await world.userWith(['AUTHORIZED']),
  ];
  const enable = (enabled = true, changes = settings) =>
    memory.repositories.fees.saveSettings(scope, {
      enabled,
      enabledOn: '2026-10-01',
      settings: { ...DEFAULT_FEE_SETTINGS, ...changes },
    });
  await enable();
  const ana = memory.addPassenger(world.company.id, {
    firstName: 'Ana',
    lastName: 'López',
    status: 'READY',
    activatedAt: new Date('2026-11-20T15:00:00Z'),
  });
  const familyId = ana.familyId;
  memory.addFamily(guardian.userId, ana.id);
  memory.addFamily(authorized.userId, ana.id, 'AUTHORIZED');
  const fee = () => memory.notifications.filter((one) => one.type === 'FEE');
  /** Los avisos de cuota desde la última vez: a quién y con qué título. */
  let seen = 0;
  const news = () => {
    const all = fee();
    const fresh = all.slice(seen);
    seen = all.length;
    return fresh.map((one) => [one.userId, one.title]);
  };
  const send = () => world.services.fees.sendReminders();
  const pay = () =>
    world.api().post(`/api/v1/fees/families/${familyId}/payments`).set(world.bearer(admin.token)).send({});
  return { ...world, scope, admin, guardian, authorized, ana, familyId, enable, fee, news, send, pay };
}

describe('recordatorios de cuota (C-06, C-07, RN-63, D-54)', () => {
  it('[C-06] [C-07] [RN-63] overdue: the text of the company goes to the guardians, never to the authorized', async () => {
    const world = await reminderWorld({ reminderText: 'Recordá pagar la cuota del micro.' });
    expect(await world.send()).toEqual({ sent: 1 });
    expect(world.fee()).toEqual([
      expect.objectContaining({
        userId: world.guardian.userId,
        title: 'Cuota del micro · vencida desde el 10/11',
        body: 'Recordá pagar la cuota del micro.',
        passengerId: null,
        tripId: null,
        data: { familyId: world.familyId.toString() },
      }),
    ]);
  });

  it('[C-06] [D-54] one a day, even owing two months; overdue, every 3 days from the oldest due date', async () => {
    const world = await reminderWorld();
    // 16/12: 36 días desde el 10/11.
    expect(await world.send()).toEqual({ sent: 1 });
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 1 });
    expect(world.news()).toEqual([
      [world.guardian.userId, 'Cuota del micro · vencida desde el 10/11'],
      [world.guardian.userId, 'Cuota del micro · vencida desde el 10/11'],
    ]);
  });

  it('[C-06] at the time the company chose, in its time zone', async () => {
    const world = await reminderWorld({ reminderTime: '09:30' });
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(29 * 60_000);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(60_000);
    expect(await world.send()).toEqual({ sent: 1 });

    // 9:00 en Montevideo son 6:00 en Ciudad de México: ahí todavía no es la hora.
    const mexico = await reminderWorld();
    mexico.memory.companies.find((one) => one.id === mexico.company.id)!.timeZone = 'America/Mexico_City';
    expect(await mexico.send()).toEqual({ sent: 0 });
  });

  it('[C-06] [D-54] if the server was off at that time, they go out when it is back, until midnight', async () => {
    const world = await reminderWorld({ reminderTime: '06:00' });
    expect(await world.send()).toEqual({ sent: 1 });
    // 19/12 a las 0:30 (39 días: le toca), antes de la hora: nada; los del 18 tampoco salen.
    world.clock.advance(2 * DAY + 15.5 * 60 * 60_000);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(6 * 60 * 60_000);
    expect(await world.send()).toEqual({ sent: 1 });
  });

  it('[C-06] the first one some days before the due date, and on the due date; prepaid, none', async () => {
    const world = await reminderWorld();
    // Paga noviembre y diciembre: queda debiendo enero, que vence el 10/01.
    await world.pay();
    await world.pay();
    world.news();
    // 7/01, 3 días antes.
    world.clock.advance(22 * DAY);
    expect(await world.send()).toEqual({ sent: 1 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 0 });
    world.clock.advance(DAY);
    expect(await world.send()).toEqual({ sent: 1 });
    expect(world.news()).toEqual([
      [world.guardian.userId, 'Cuota del micro · vence el 10/01'],
      [world.guardian.userId, 'Cuota del micro · vence el 10/01'],
    ]);

    // Si ya pagó enero, el 7/01 no le llega nada.
    const prepaid = await reminderWorld();
    for (let month = 0; month < 3; month++) await prepaid.pay();
    prepaid.clock.advance(22 * DAY);
    expect(await prepaid.send()).toEqual({ sent: 0 });
  });

  it('[C-06] nothing with the module off, for a suspended company, or a family without active children', async () => {
    const off = await reminderWorld();
    await off.enable(false);
    expect(await off.send()).toEqual({ sent: 0 });

    const suspended = await reminderWorld();
    suspended.memory.companies.find((one) => one.id === suspended.company.id)!.status = 'SUSPENDED';
    expect(await suspended.send()).toEqual({ sent: 0 });

    const gone = await reminderWorld();
    gone.ana.deactivatedAt = new Date('2026-12-01T12:00:00Z');
    expect(await gone.send()).toEqual({ sent: 0 });
  });

  it('[RN-53] a guardian who turned fee notices off gets nothing', async () => {
    const world = await reminderWorld();
    await world.memory.repositories.notificationPreferences.save(world.guardian.userId, { types: { FEE: false } });
    await world.send();
    expect(world.fee()).toEqual([]);
  });

  it('[C-06] feeRemindersJob runs every 15 minutes', async () => {
    const world = await reminderWorld();
    const job = createJobs(world.services, testConfig()).find((item) => item.name === 'feeRemindersJob')!;
    expect(job.nextRun(new Date('2026-12-16T12:00:00.000Z'))).toEqual(new Date('2026-12-16T12:15:00.000Z'));
    expect(job.nextRun(new Date('2026-12-16T12:14:59.999Z'))).toEqual(new Date('2026-12-16T12:15:00.000Z'));
    expect(await job.run()).toEqual({ sent: 1 });
  });
});

describe('aviso de que quedó al día (C-08, D-54)', () => {
  it('[C-08] paying everything it owed: the guardians get it and the reminders stop', async () => {
    const world = await reminderWorld();
    expect((await world.pay()).body.owedSince).toBe('2026-12');
    // Sigue debiendo diciembre: no sale.
    expect(world.news()).toEqual([]);
    expect((await world.pay()).body.owedSince).toBeNull();
    expect(world.fee()).toEqual([
      expect.objectContaining({
        userId: world.guardian.userId,
        title: 'Quedaste al día con la cuota',
        body: 'La empresa registró tu pago. ¡Gracias!',
        data: { familyId: world.familyId.toString() },
      }),
    ]);
    expect(feeNoticeTexts.upToDate).toBe('Quedaste al día con la cuota');
    world.news();
    // Pagar por adelantado no lo repite.
    await world.pay();
    expect(world.news()).toEqual([]);
    world.clock.advance(3 * DAY);
    expect(await world.send()).toEqual({ sent: 0 });
  });

  it('[C-08] undoing the payment brings the reminders back', async () => {
    const world = await reminderWorld();
    await world.pay();
    const last = await world.pay();
    const december = last.body.payments[0].id as string;
    await world.api().delete(`/api/v1/fees/payments/${december}`).set(world.bearer(world.admin.token));
    world.news();
    // 19/12: 9 días desde el 10/12, el que vuelve a deber.
    world.clock.advance(3 * DAY);
    expect(await world.send()).toEqual({ sent: 1 });
    expect(world.news()).toEqual([[world.guardian.userId, 'Cuota del micro · vencida desde el 10/12']]);
  });

  it('[C-08] a family that was not overdue gets no notice when it pays', async () => {
    const world = await reminderWorld();
    // Activa desde hoy y con vencimiento el 20: debe diciembre, que todavía no venció.
    world.ana.activatedAt = new Date('2026-12-16T11:00:00Z');
    const patched = await world
      .api()
      .patch(`/api/v1/fees/families/${world.familyId}`)
      .set(world.bearer(world.admin.token))
      .send({ dueDay: 20 });
    expect(patched.body).toMatchObject({ status: 'UP_TO_DATE', next: { month: '2026-12' } });
    expect((await world.pay()).status).toBe(201);
    expect(world.news()).toEqual([]);
  });
});
