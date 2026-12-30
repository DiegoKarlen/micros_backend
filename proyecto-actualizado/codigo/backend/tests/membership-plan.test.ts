import { describe, expect, it } from 'vitest';
import { membershipMessages } from '../src/services/membership.service';
import { familyWorld } from './helpers/families';

/**
 * La familia de Tomás (todavía sin activar) en una empresa activa, con dos franjas: de 1 a 2 pasajeros
 * a US$ 10 y de 3 a 10 a US$ 30. Hoy es el 16/12/2026.
 */
async function planWorld() {
  const world = await familyWorld();
  const { memory, company } = world;
  const tier = async (minPassengers: number, maxPassengers: number | null, priceUsd: string) =>
    (await memory.repositories.priceTiers.create({
      minPassengers,
      maxPassengers,
      priceUsd,
      validFrom: '2026-01-01',
    })) as {
      id: bigint;
    };
  const small = await tier(1, 2, '10.00');
  const large = await tier(3, 10, '30.00');
  const period = async (
    startsOn: string,
    endsOn: string,
    data: { status?: 'IN_PROGRESS' | 'UNPAID' | 'PAID'; peak?: number; tierId?: bigint; amountUsd?: string } = {},
  ) => {
    await memory.repositories.membership.createPeriod(
      { companyId: company.id },
      {
        startsOn,
        endsOn,
        dueOn: startsOn,
        priceTierId: data.tierId ?? small.id,
        peakPassengers: data.peak ?? 2,
        amountUsd: data.amountUsd ?? '10.00',
      },
    );
    const row = memory.periods.at(-1)!;
    if (data.status) row.status = data.status;
    return row;
  };
  const active = (count: number) => {
    for (let i = 0; i < count; i++) {
      memory.addPassenger(company.id, {
        firstName: `Activo ${i}`,
        status: 'READY',
        activatedAt: new Date('2026-12-02T12:00:00Z'),
      });
    }
  };
  const plan = async () => {
    const response = await world.as(world.admin).get('/membership/plan');
    expect(response.status).toBe(200);
    return response.body;
  };
  const confirm = async () => {
    world.tomas.documentNumber = '1111111';
    memory.addAddress(world.family.id);
    expect((await world.as(world.admin).post(`/families/${world.family.id}/confirm-details`)).status).toBe(200);
  };
  const membershipNotices = () =>
    memory.notifications
      .filter((one) => one.type === 'MEMBERSHIP')
      .map(({ userId, title, body, data }) => ({ userId, title, body, data }));
  const companyRow = memory.companies.find((one) => one.id === company.id)!;
  return { ...world, small, large, period, active, plan, confirm, membershipNotices, companyRow };
}

describe('«Tu plan» y subir de franja (P-17, RN-10)', () => {
  it('[P-17] shows passengers, tier, amount, the next due date and the status of the month in progress', async () => {
    const world = await planWorld();
    world.active(2);
    // Uno dado de baja no cuenta.
    world.memory.addPassenger(world.company.id, { status: 'INACTIVE', activatedAt: new Date('2026-12-02T12:00:00Z') });
    await world.period('2026-11-01', '2026-11-30', { status: 'PAID' });
    const december = await world.period('2026-12-01', '2026-12-31', { tierId: world.large.id, amountUsd: '30.00' });
    await world.period('2027-01-01', '2027-01-31');
    expect(await world.plan()).toEqual({
      status: 'ACTIVE',
      activePassengers: 2,
      // La del período, aunque hoy le tocaría otra: dentro del período no baja (RN-10).
      priceTier: { id: world.large.id.toString(), minPassengers: 3, maxPassengers: 10 },
      amountUsd: '30.00',
      trialEndsOn: null,
      trialDaysLeft: null,
      nextDueOn: '2026-12-01',
      overdue: true,
      currentMonth: { id: december.id.toString(), startsOn: '2026-12-01', endsOn: '2026-12-31', status: 'IN_PROGRESS' },
    });
    december.status = 'PAID';
    // Al día: vence el período siguiente.
    expect(await world.plan()).toMatchObject({ nextDueOn: '2027-01-01', overdue: false });
  });

  it('[P-17] a month that falls due today is the next due date, not overdue yet; the oldest unpaid one goes first', async () => {
    const world = await planWorld();
    await world.period('2026-11-16', '2026-12-15', { status: 'UNPAID' });
    const today = await world.period('2026-12-16', '2027-01-15');
    expect(await world.plan()).toMatchObject({ nextDueOn: '2026-11-16', overdue: true });
    world.memory.periods.find((one) => one.startsOn === '2026-11-16')!.status = 'PAID';
    // El que termina hoy todavía es el en curso.
    today.endsOn = '2026-12-16';
    expect((await world.plan()).currentMonth).toMatchObject({ id: today.id.toString(), endsOn: '2026-12-16' });
    today.endsOn = '2027-01-15';
    expect(await world.plan()).toMatchObject({
      nextDueOn: '2026-12-16',
      overdue: false,
      currentMonth: { id: today.id.toString(), status: 'IN_PROGRESS' },
    });
  });

  it('[P-17] [P-14] in the trial it shows the days left and the tier it would pay today', async () => {
    const world = await planWorld();
    Object.assign(world.companyRow, { status: 'TRIAL', trialEndsOn: '2027-01-10', billingDay: 22 });
    world.active(3);
    expect(await world.plan()).toEqual({
      status: 'TRIAL',
      activePassengers: 3,
      priceTier: { id: world.large.id.toString(), minPassengers: 3, maxPassengers: 10 },
      amountUsd: '30.00',
      trialEndsOn: '2027-01-10',
      trialDaysLeft: 25,
      // El primer vencimiento desde el fin de la prueba (D-42).
      nextDueOn: '2027-01-22',
      overdue: false,
      currentMonth: null,
    });
    // Sin pasajeros, la más baja (17/12); la prueba que terminó y todavía no pasó a activa, 0 días.
    world.memory.passengers.splice(0);
    world.companyRow.trialEndsOn = '2026-12-10';
    expect(await world.plan()).toMatchObject({
      activePassengers: 0,
      priceTier: { id: world.small.id.toString() },
      amountUsd: '10.00',
      trialDaysLeft: 0,
    });
    // Sin ninguna franja vigente, ni franja ni monto.
    world.memory.priceTiers.splice(0);
    Object.assign(world.companyRow, { status: 'ACTIVE', trialEndsOn: null });
    expect(await world.plan()).toMatchObject({
      priceTier: null,
      amountUsd: null,
      trialEndsOn: null,
      trialDaysLeft: null,
      nextDueOn: null,
    });
  });

  it('[RN-10] [P-17] activating the passenger that goes over the tier raises it now and tells the admins the new amount', async () => {
    const world = await planWorld();
    world.active(2);
    const december = await world.period('2026-12-01', '2026-12-31');
    await world.confirm();
    expect(december).toMatchObject({ peakPassengers: 3, priceTierId: world.large.id, amountUsd: '30.00' });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: null,
      entity: 'membership_period',
      entityId: december.id,
      action: 'UPDATE',
      before: { priceTierId: world.small.id.toString() },
      after: { priceTierId: world.large.id.toString(), peakPassengers: 3, amountUsd: '30.00' },
    });
    expect(world.membershipNotices()).toEqual([
      {
        userId: world.admin.userId,
        title: 'Subiste de franja',
        body: 'Ahora tenés 3 pasajeros activos. Este mes pagás US$ 30.00.',
        data: { membershipPeriodId: december.id.toString(), priceTierId: world.large.id.toString() },
      },
    ]);
    expect(membershipMessages.upgradeBody(3, '30.00')).toBe(world.membershipNotices()[0]!.body);
    expect((await world.plan()).amountUsd).toBe('30.00');
  });

  it('[RN-10] inside its tier only the passengers go up; it never goes down; a paid month and the trial stay as they are', async () => {
    const world = await planWorld();
    world.active(1);
    const december = await world.period('2026-12-01', '2026-12-31', { peak: 1 });
    const logged = world.memory.changeLog.length;
    await world.confirm();
    expect(december).toMatchObject({ peakPassengers: 2, priceTierId: world.small.id, amountUsd: '10.00' });
    expect(world.memory.changeLog.length).toBe(logged + 1);
    expect(world.membershipNotices()).toEqual([]);

    // Ya tiene 3 contados: activar otro hasta 3 no cambia nada.
    const again = await planWorld();
    again.active(2);
    const counted = await again.period('2026-12-01', '2026-12-31', { peak: 3 });
    await again.confirm();
    expect(counted).toMatchObject({ peakPassengers: 3, priceTierId: again.small.id });

    // Pagado y sin pasar el tope, queda como se pagó y no avisa.
    const quiet = await planWorld();
    quiet.active(1);
    const kept = await quiet.period('2026-12-01', '2026-12-31', { status: 'PAID', peak: 1 });
    await quiet.confirm();
    expect(kept).toMatchObject({ peakPassengers: 1, priceTierId: quiet.small.id, amountUsd: '10.00' });
    expect(quiet.membershipNotices()).toEqual([]);

    // En la prueba no hay período: no pasa nada (el de la próxima vez no es el de hoy).
    const trial = await planWorld();
    trial.active(2);
    const next = await trial.period('2027-01-01', '2027-01-31');
    await trial.confirm();
    expect(next.peakPassengers).toBe(2);
    expect(trial.membershipNotices()).toEqual([]);
  });

  it('[RN-10] [D-57] over the tier in a paid month: the month stays as paid and the new tier goes from the next one', async () => {
    const world = await planWorld();
    world.active(2);
    const settled = await world.period('2026-12-01', '2026-12-31', { status: 'PAID' });
    const logged = world.memory.changeLog.length;
    await world.confirm();
    expect(settled).toMatchObject({ peakPassengers: 2, priceTierId: world.small.id, amountUsd: '10.00' });
    expect(world.memory.changeLog.length).toBe(logged + 1);
    const notice = {
      userId: world.admin.userId,
      title: 'Subiste de franja',
      body: 'Ahora tenés 3 pasajeros activos. Este mes ya está pagado; desde el próximo pagás US$ 30.00.',
      data: { membershipPeriodId: settled.id.toString(), priceTierId: world.large.id.toString() },
    };
    expect(world.membershipNotices()).toEqual([notice]);
    // Otro más en la misma franja no vuelve a avisar.
    world.memory.addPassenger(world.company.id, { firstName: 'Ema', status: 'WAITING_FOR_FAMILY' });
    const ema = world.memory.passengers.at(-1)!;
    Object.assign(ema, { status: 'READY', activatedAt: new Date('2026-12-16T12:00:00Z') });
    await world.memory.repositories.transactions.run(async (tx) =>
      world.services.membership.announceUpgrade(
        { companyId: world.company.id },
        await world.services.membership.recount({ companyId: world.company.id }, tx),
      ),
    );
    expect(world.membershipNotices()).toEqual([notice]);
  });

  it('[RN-10] a tier without a cap covers every passenger: only the passengers go up', async () => {
    const world = await planWorld();
    world.memory.priceTiers.find((one) => one.id === world.large.id)!.maxPassengers = null;
    world.active(2);
    const december = await world.period('2026-12-01', '2026-12-31', { tierId: world.large.id, amountUsd: '30.00' });
    const logged = world.memory.changeLog.length;
    await world.confirm();
    expect(december).toMatchObject({ peakPassengers: 3, priceTierId: world.large.id, amountUsd: '30.00' });
    expect(world.memory.changeLog.length).toBe(logged + 1);
    expect(world.membershipNotices()).toEqual([]);
  });

  it('[RN-10] over every tier it counts the passengers and keeps the amount', async () => {
    const world = await planWorld();
    world.memory.priceTiers.splice(1);
    world.active(2);
    const december = await world.period('2026-12-01', '2026-12-31');
    await world.confirm();
    expect(december).toMatchObject({ peakPassengers: 3, priceTierId: world.small.id, amountUsd: '10.00' });
    expect(world.membershipNotices()).toEqual([]);
  });

  it('[RN-10] [E-19] a passenger who comes back counts again for the tier', async () => {
    const world = await planWorld();
    world.active(2);
    const december = await world.period('2026-12-01', '2026-12-31');
    world.memory.addAddress(world.family.id);
    Object.assign(world.tomas, {
      status: 'INACTIVE',
      activatedAt: new Date('2026-12-02T12:00:00Z'),
      documentNumber: '1',
    });
    expect((await world.as(world.admin).post(`/passengers/${world.tomas.id}/activate`)).status).toBe(200);
    expect(december).toMatchObject({ peakPassengers: 3, priceTierId: world.large.id });
    expect(world.membershipNotices()).toHaveLength(1);
    // Volver sin estar listo no cuenta.
    const other = await planWorld();
    other.active(2);
    const counted = await other.period('2026-12-01', '2026-12-31');
    other.tomas.status = 'INACTIVE';
    expect((await other.as(other.admin).post(`/passengers/${other.tomas.id}/activate`)).status).toBe(200);
    expect(counted.peakPassengers).toBe(2);
  });
});
