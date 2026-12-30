import { describe, expect, it } from 'vitest';
import { companyWorld } from './helpers/companies';

type PeriodStatus = 'IN_PROGRESS' | 'UNPAID' | 'PAID';

/**
 * «Transportes Sur», activa, vence cada 16 (Montevideo), con su administradora y dos franjas: de 1 a 2
 * pasajeros a US$ 10 y de 3 a 10 a US$ 30. Hoy es el 16/12/2026 a las 09:00 de Montevideo.
 */
async function duesWorld() {
  const world = companyWorld();
  const { memory, company, services } = world;
  const row = memory.companies.find((one) => one.id === company.id)!;
  row.billingDay = 16;
  const admin = await world.userWith(['ADMIN']);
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
  const period = async (startsOn: string, endsOn: string, status: PeriodStatus = 'IN_PROGRESS', dueOn = startsOn) => {
    await memory.repositories.membership.createPeriod(
      { companyId: company.id },
      { startsOn, endsOn, dueOn, priceTierId: small.id, peakPassengers: 1, amountUsd: '10.00' },
    );
    const created = memory.periods.at(-1)!;
    created.status = status;
    return created;
  };
  const active = (count: number) => {
    for (let i = 0; i < count; i++) {
      memory.addPassenger(company.id, {
        firstName: `Activo ${i}`,
        status: 'READY',
        activatedAt: new Date('2026-11-20T12:00:00Z'),
      });
    }
  };
  const periods = () =>
    memory.periods
      .filter((one) => one.companyId === company.id)
      .map(({ startsOn, endsOn, dueOn, status, priceTierId, peakPassengers, amountUsd }) => ({
        startsOn,
        endsOn,
        dueOn,
        status,
        priceTierId,
        peakPassengers,
        amountUsd,
      }));
  const notices = () =>
    memory.notifications
      .filter((one) => one.type === 'MEMBERSHIP')
      .map(({ userId, title, body, data }) => ({ userId, title, body, data }));
  /** Pasó a activa en ese momento, según el registro de cambios. */
  const activatedAt = (createdAt: Date) =>
    memory.changeLog.push({
      id: 900n + BigInt(memory.changeLog.length),
      companyId: company.id,
      userId: null,
      entity: 'company',
      entityId: company.id,
      action: 'UPDATE',
      before: { status: 'SUSPENDED' },
      after: { status: 'ACTIVE' },
      createdAt,
    });
  const status = async () => {
    const found = await memory.repositories.companies.lockStatus(company.id, undefined as never);
    return { status: found!.status, suspensionReason: found!.suspensionReason, suspendedAt: found!.suspendedAt };
  };
  const membership = services.membership;
  return { ...world, row, admin, small, large, period, active, periods, notices, activatedAt, status, membership };
}

describe('cierre del mes de la membresía (P-06, D-57)', () => {
  it('[P-06] [RN-10] [RN-14] on its due day the ended month stays unpaid and the next one starts with the active passengers', async () => {
    const world = await duesWorld();
    world.active(3);
    // Uno dado de baja ya no cuenta para el mes nuevo (RN-14).
    world.memory.addPassenger(world.company.id, {
      firstName: 'Baja',
      status: 'INACTIVE',
      activatedAt: new Date('2026-11-20T12:00:00Z'),
    });
    await world.period('2026-10-16', '2026-11-15', 'PAID');
    await world.period('2026-11-16', '2026-12-15');
    // Pasó a activa hace mucho (al salir de la prueba): el mes sigue al anterior.
    world.activatedAt(new Date('2026-10-16T03:00:00Z'));
    expect(await world.membership.closeMonths()).toEqual({ closed: 1, opened: 1, withoutTier: 0 });
    expect(world.periods()).toEqual([
      expect.objectContaining({ startsOn: '2026-10-16', status: 'PAID' }),
      expect.objectContaining({ startsOn: '2026-11-16', status: 'UNPAID' }),
      {
        startsOn: '2026-12-16',
        endsOn: '2027-01-15',
        dueOn: '2026-12-16',
        status: undefined,
        priceTierId: world.large.id,
        peakPassengers: 3,
        amountUsd: '30.00',
      },
    ]);
    // Otra corrida (u otro servidor) no encuentra nada.
    expect(await world.membership.closeMonths()).toEqual({ closed: 0, opened: 0, withoutTier: 0 });
    expect(world.periods()).toHaveLength(3);
    expect(world.logLines.at(-1)).toMatchObject({ msg: 'membership months closed', closed: 0, opened: 0 });
  });

  it('[P-06] the day before its due day nothing closes; without passengers the lowest tier, without tiers it waits', async () => {
    const world = await duesWorld();
    await world.period('2026-11-17', '2026-12-16');
    expect(await world.membership.closeMonths()).toEqual({ closed: 0, opened: 0, withoutTier: 0 });
    expect(world.periods()).toHaveLength(1);

    const empty = await duesWorld();
    await empty.period('2026-11-16', '2026-12-15');
    expect(await empty.membership.closeMonths()).toEqual({ closed: 1, opened: 1, withoutTier: 0 });
    expect(empty.periods().at(-1)).toMatchObject({
      startsOn: '2026-12-16',
      priceTierId: empty.small.id,
      peakPassengers: 0,
    });

    const none = await duesWorld();
    await none.period('2026-11-16', '2026-12-15');
    none.memory.priceTiers.splice(0);
    expect(await none.membership.closeMonths()).toEqual({ closed: 1, opened: 0, withoutTier: 1 });
    expect(none.logLines.at(-2)).toMatchObject({
      level: 50,
      msg: 'no price tier for the month',
      startsOn: '2026-12-16',
    });
  });

  it('[P-06] [D-57] a suspended or inactive company gets no new months; back again, the next starts on its next due date', async () => {
    const world = await duesWorld();
    world.active(1);
    await world.period('2026-10-16', '2026-11-15', 'UNPAID');
    for (const status of ['SUSPENDED', 'INACTIVE', 'TRIAL'] as const) {
      world.row.status = status;
      expect(await world.membership.closeMonths()).toEqual({ closed: 0, opened: 0, withoutTier: 0 });
    }
    expect(world.periods()).toHaveLength(1);
    // Pagó y volvió el 10/12: no se cobran los meses que estuvo suspendida.
    world.row.status = 'ACTIVE';
    world.activatedAt(new Date('2026-12-10T15:00:00Z'));
    expect(await world.membership.closeMonths()).toEqual({ closed: 0, opened: 1, withoutTier: 0 });
    expect(world.periods().at(-1)).toMatchObject({ startsOn: '2026-12-16', endsOn: '2027-01-15', peakPassengers: 1 });

    // Entre su vuelta y el mes nuevo no tiene mes en curso.
    const gap = await duesWorld();
    await gap.period('2026-10-16', '2026-11-15', 'PAID');
    gap.clock.advance(-60 * 60_000 * 24);
    const plan = await gap.api().get('/api/v1/membership/plan').set(gap.bearer(gap.admin.token));
    expect(plan.body).toMatchObject({ currentMonth: null, nextDueOn: '2026-12-16', overdue: false });

    // Volvió hoy, después del vencimiento de hoy en su zona: igual arranca hoy.
    const today = await duesWorld();
    await today.period('2026-09-16', '2026-10-15', 'UNPAID');
    today.activatedAt(new Date('2026-12-16T11:00:00Z'));
    await today.membership.closeMonths();
    expect(today.periods().at(-1)).toMatchObject({ startsOn: '2026-12-16' });

    // Volvió el 17 a la madrugada de Montevideo: el mes siguiente arranca el 16/1.
    const later = await duesWorld();
    await later.period('2026-09-16', '2026-10-15', 'UNPAID');
    later.activatedAt(new Date('2026-12-17T04:00:00Z'));
    later.clock.advance(17 * 60 * 60_000);
    expect(await later.membership.closeMonths()).toEqual({ closed: 0, opened: 0, withoutTier: 0 });
  });
});

describe('vencimiento y suspensión de la membresía (P-15, P-16)', () => {
  it('[P-15] reminds the admins 3 days before, once, from 09:00 of the company', async () => {
    const world = await duesWorld();
    await world.period('2026-11-19', '2026-12-18', 'PAID');
    world.clock.advance(-60_000);
    expect(await world.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });
    world.clock.advance(60_000);
    expect(await world.membership.checkDues()).toEqual({ reminders: 1, suspended: 0 });
    expect(await world.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });
    expect(world.logLines.at(-1)).toMatchObject({ msg: 'membership dues checked', reminders: 0, suspended: 0 });
    expect(world.notices()).toEqual([
      {
        userId: world.admin.userId,
        title: 'Tu membresía vence el 19/12',
        body: 'Pagala a tiempo para que tu empresa siga usando MICROS sin cortes.',
        data: { reminder: 'BEFORE', dueOn: '2026-12-19' },
      },
    ]);
    // Cuatro días antes, todavía no.
    const early = await duesWorld();
    await early.period('2026-11-20', '2026-12-19', 'PAID');
    expect(await early.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });
  });

  it('[P-15] on the due day, if it is not paid, with the amount and the day it gets suspended', async () => {
    const world = await duesWorld();
    await world.period('2026-11-16', '2026-12-15', 'PAID');
    const december = await world.period('2026-12-16', '2027-01-15');
    december.amountUsd = '30.00';
    expect(await world.membership.checkDues()).toEqual({ reminders: 1, suspended: 0 });
    expect(world.notices()).toEqual([
      {
        userId: world.admin.userId,
        title: 'Hoy vence tu membresía',
        body: 'Este mes pagás US$ 30.00. Si el 21/12 sigue sin pagar, la empresa se suspende.',
        data: { reminder: 'DUE', dueOn: '2026-12-16' },
      },
    ]);
    // Pagado, no.
    const paid = await duesWorld();
    await paid.period('2026-12-16', '2027-01-15', 'PAID');
    expect(await paid.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });
  });

  it('[P-16] [RN-13] from the due day the admins see the fixed notice: «Tu plan» says the due date already came', async () => {
    const world = await duesWorld();
    await world.period('2026-11-16', '2026-12-15', 'PAID');
    const december = await world.period('2026-12-16', '2027-01-15');
    const plan = async () => {
      const { nextDueOn, overdue } = (
        await world.api().get('/api/v1/membership/plan').set(world.bearer(world.admin.token))
      ).body;
      return { nextDueOn, overdue };
    };
    // Hoy vence: el aviso fijo ya se ve, aunque todavía no esté vencida (eso es desde mañana, P-03).
    expect(await plan()).toEqual({ nextDueOn: '2026-12-16', overdue: false });
    december.status = 'PAID';
    expect(await plan()).toEqual({ nextDueOn: '2027-01-16', overdue: false });
  });

  it('[P-16] [RN-13] the last day of grace says it gets suspended tomorrow; past the grace days it suspends itself', async () => {
    // Venció el 11/12: con los 5 días de gracia por defecto, se suspende el 16.
    const world = await duesWorld();
    await world.period('2026-12-11', '2027-01-10', 'UNPAID');
    expect(await world.membership.checkDues()).toEqual({ reminders: 0, suspended: 1 });
    expect(await world.status()).toEqual({
      status: 'SUSPENDED',
      suspensionReason: 'NONPAYMENT',
      suspendedAt: new Date('2026-12-16T12:00:00Z'),
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: null,
      entity: 'company',
      entityId: world.company.id,
      action: 'UPDATE',
      before: { status: 'ACTIVE', suspensionReason: null },
      after: { status: 'SUSPENDED', suspensionReason: 'NONPAYMENT' },
    });
    expect(world.realtime.disconnected).toEqual([`user:${world.admin.userId}`]);
    expect(world.notices()).toEqual([
      {
        userId: world.admin.userId,
        title: 'Tu empresa quedó suspendida',
        body: 'La membresía venció el 11/12 y no se pagó. Cuando se registre el pago, la empresa vuelve a funcionar.',
        data: { reminder: 'SUSPENDED', dueOn: '2026-12-11' },
      },
    ]);
    // Ya suspendida: no hace nada más.
    expect(await world.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });

    // Un día antes (5 días de gracia, por defecto): el aviso de que mañana se suspende.
    const last = await duesWorld();
    await last.period('2026-12-12', '2027-01-11', 'UNPAID');
    expect(await last.membership.checkDues()).toEqual({ reminders: 1, suspended: 0 });
    expect(last.notices()).toEqual([
      {
        userId: last.admin.userId,
        title: 'Mañana se suspende tu empresa',
        body: 'La membresía venció el 12/12 y sigue sin pagar. Pagala hoy para que tu empresa siga funcionando.',
        data: { reminder: 'LAST_DAY', dueOn: '2026-12-12' },
      },
    ]);
    expect((await last.status()).status).toBe('ACTIVE');
  });

  it('[P-16] with 0 or 1 grace days: suspended on the due day, or only the due-day reminder', async () => {
    const zero = await duesWorld();
    await zero.period('2026-12-16', '2027-01-15');
    zero.memory.parameters.set('membership_grace_days', '0');
    expect(await zero.membership.checkDues()).toEqual({ reminders: 0, suspended: 1 });

    const one = await duesWorld();
    await one.period('2026-12-16', '2027-01-15');
    one.memory.parameters.set('membership_grace_days', '1');
    expect(await one.membership.checkDues()).toEqual({ reminders: 1, suspended: 0 });
    expect(one.notices().map((notice) => notice.data)).toEqual([{ reminder: 'DUE', dueOn: '2026-12-16' }]);
  });

  it('[P-16] a company suspended by hand, inactive or in its trial is neither reminded nor suspended again', async () => {
    for (const status of ['SUSPENDED', 'INACTIVE', 'TRIAL'] as const) {
      const world = await duesWorld();
      await world.period('2026-11-11', '2026-12-10', 'UNPAID');
      await world.period('2026-12-16', '2027-01-15');
      world.row.status = status;
      expect(await world.membership.checkDues()).toEqual({ reminders: 0, suspended: 0 });
      expect(world.notices()).toEqual([]);
    }
  });
});
