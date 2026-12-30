import { describe, expect, it } from 'vitest';
import { membershipMessages } from '../src/services/membership.service';
import { companyWorld } from './helpers/companies';

/** Dos empresas con sus meses, una franja, un administrador del sistema y la administradora de la primera. */
async function monthsWorld() {
  const world = companyWorld();
  const { memory, company, other } = world;
  const system = await world.userWith([]);
  memory.makeSystemAdmin(system.userId);
  const admin = await world.userWith(['ADMIN']);
  const tier = (await memory.repositories.priceTiers.create({
    minPassengers: 1,
    maxPassengers: 10,
    priceUsd: '30.00',
    validFrom: '2026-01-01',
  })) as { id: bigint };
  const month = async (companyId: bigint, startsOn: string, status?: 'UNPAID' | 'PAID' | 'IN_PROGRESS') => {
    const endsOn = `${startsOn.slice(0, 8)}28`;
    await memory.repositories.membership.createPeriod(
      { companyId },
      { startsOn, endsOn, dueOn: startsOn, priceTierId: tier.id, peakPassengers: 4, amountUsd: '30.00' },
    );
    const row = memory.periods.at(-1)!;
    if (status) row.status = status;
    return row.id;
  };
  const sys = world.bearer(system.token);
  const pay = (id: bigint | string, body: object = {}) =>
    world.api().post(`/api/v1/admin/memberships/${id}/payments`).set(sys).send(body);
  const list = (query = '') => world.api().get(`/api/v1/admin/memberships${query}`).set(sys);
  const suspend = (companyId: bigint, reason: 'MANUAL' | 'NONPAYMENT') => {
    memory.companies.find((one) => one.id === companyId)!.status = 'SUSPENDED';
    memory.suspensions.set(companyId, { suspendedAt: new Date('2026-12-12T12:00:00Z'), suspensionReason: reason });
  };
  const statusOf = (companyId: bigint) => [
    memory.companies.find((one) => one.id === companyId)!.status,
    memory.suspensions.get(companyId)?.suspensionReason ?? null,
  ];
  return { ...world, company, other, system, admin, tier, month, pay, list, suspend, statusOf };
}

describe('meses de membresía y pagos (P-07, P-18, RN-12, D-56)', () => {
  it('[P-07] the system admin sees every month, newest first, filtered by the month it starts and by status', async () => {
    const world = await monthsWorld();
    await world.month(world.company.id, '2026-11-16', 'PAID');
    await world.month(world.company.id, '2026-12-16');
    await world.month(world.other.id, '2026-12-01', 'UNPAID');
    await world.month(world.other.id, '2027-01-01');
    await world.month(world.other.id, '2026-12-02', 'PAID');
    const inProgress = await world.list('?status=IN_PROGRESS');
    expect(inProgress.body.data.map((one: { startsOn: string }) => one.startsOn)).toEqual(['2027-01-01', '2026-12-16']);
    // El mes que empieza el 1/1 no es de diciembre.
    const december = (await world.list('?month=2026-12')).body.data;
    expect(december.map((one: { startsOn: string }) => one.startsOn)).toEqual([
      '2026-12-16',
      '2026-12-02',
      '2026-12-01',
    ]);
    world.memory.periods.splice(-2);
    const all = await world.list();
    expect(all.status).toBe(200);
    // Por día en que empieza, y el mismo día, por nombre.
    expect(
      all.body.data.map((one: { company: { name: string }; startsOn: string; status: string }) => [
        one.company.name,
        one.startsOn,
        one.status,
      ]),
    ).toEqual([
      ['Transportes Sur', '2026-12-16', 'IN_PROGRESS'],
      ['Otra empresa', '2026-12-01', 'UNPAID'],
      ['Transportes Sur', '2026-11-16', 'PAID'],
    ]);
    expect(all.body.data[0]).toEqual({
      id: expect.any(String),
      company: { id: world.company.id.toString(), name: 'Transportes Sur' },
      startsOn: '2026-12-16',
      endsOn: '2026-12-28',
      dueOn: '2026-12-16',
      peakPassengers: 4,
      priceTier: { id: world.tier.id.toString(), minPassengers: 1, maxPassengers: 10 },
      amountUsd: '30.00',
      status: 'IN_PROGRESS',
      payment: null,
    });
    expect((await world.list('?month=2026-11&status=PAID')).body.data).toHaveLength(1);
    expect((await world.list('?status=UNPAID')).body.data.map((one: { startsOn: string }) => one.startsOn)).toEqual([
      '2026-12-01',
    ]);
    const bad = await world.list('?month=2026-13&status=OTHER');
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields).toEqual({
      month: 'Elegí un mes, por ejemplo 2027-01.',
      status: 'Elegí en curso, sin pagar o pagado.',
    });
  });

  it('[P-07] the company admin sees only the months of her company', async () => {
    const world = await monthsWorld();
    await world.month(world.company.id, '2026-11-16', 'PAID');
    await world.month(world.other.id, '2026-12-01');
    const response = await world.api().get('/api/v1/membership/months').set(world.bearer(world.admin.token));
    expect(response.status).toBe(200);
    expect(response.body.data.map((one: { company: { id: string } }) => one.company.id)).toEqual([
      world.company.id.toString(),
    ]);
  });

  it('[P-18] [RN-12] records a payment by hand, with who and how, once: a paid month is an error', async () => {
    const world = await monthsWorld();
    const id = await world.month(world.company.id, '2026-12-16');
    const response = await world.pay(id, { paidOn: '2026-12-15', reference: '  Transferencia 123 ' });
    expect(response.status).toBe(200);
    const me = world.memory.users.find((one) => one.id === world.system.userId)!;
    expect(response.body).toMatchObject({
      id: id.toString(),
      status: 'PAID',
      payment: {
        method: 'MANUAL',
        paidOn: '2026-12-15',
        reference: 'Transferencia 123',
        recordedBy: { id: world.system.userId.toString(), firstName: me.firstName, lastName: me.lastName },
      },
    });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.system.userId,
      entity: 'membership_period',
      entityId: id,
      action: 'UPDATE',
      before: { status: 'IN_PROGRESS' },
      after: { status: 'PAID', paidOn: '2026-12-15', reference: 'Transferencia 123' },
    });
    const again = await world.pay(id);
    expect(again.status).toBe(409);
    expect(again.body.error).toEqual({ code: 'MEMBERSHIP_ALREADY_PAID', message: membershipMessages.alreadyPaid });
    expect(membershipMessages.alreadyPaid).toBe('Ese mes ya está pagado.');
    expect(world.memory.membershipPayments).toHaveLength(1);
    expect((await world.pay(999_999n)).status).toBe(404);
  });

  it('[P-18] the day of the payment is today in the company by default, and never one that has not come', async () => {
    const world = await monthsWorld();
    const first = await world.month(world.company.id, '2026-12-16');
    // 12:00 UTC es 9:00 del 16/12 en Montevideo.
    expect((await world.pay(first)).body.payment).toMatchObject({ paidOn: '2026-12-16', reference: null });
    const second = await world.month(world.company.id, '2027-01-16');
    const future = await world.pay(second, { paidOn: '2026-12-17' });
    expect(future.status).toBe(400);
    expect(future.body.error.code).toBe('VALIDATION_ERROR');
    expect(future.body.error.fields).toEqual({ paidOn: membershipMessages.futurePayment });
    expect(membershipMessages.futurePayment).toBe('El pago no puede ser de un día que todavía no llegó.');
    const long = await world.pay(second, { reference: 'x'.repeat(121), paidOn: 'ayer' });
    expect(long.body.error.fields).toEqual({
      reference: 'La referencia puede tener hasta 120 letras.',
      paidOn: 'Elegí una fecha.',
    });
    // Una referencia vacía queda sin referencia.
    expect((await world.pay(second, { reference: '  ' })).body.payment.reference).toBeNull();
  });

  it('[P-18] [P-16] [D-56] suspended for non-payment, it comes back when it owes nothing; by hand, it does not', async () => {
    const world = await monthsWorld();
    const november = await world.month(world.company.id, '2026-11-16');
    const december = await world.month(world.company.id, '2026-12-16');
    // Uno que todavía no venció no cuenta como deuda.
    await world.month(world.company.id, '2026-12-17');
    world.suspend(world.company.id, 'NONPAYMENT');
    await world.pay(november);
    // Todavía debe diciembre, que vence hoy.
    expect(world.statusOf(world.company.id)).toEqual(['SUSPENDED', 'NONPAYMENT']);
    await world.pay(december);
    expect(world.statusOf(world.company.id)).toEqual(['ACTIVE', null]);
    expect(world.memory.suspensions.get(world.company.id)).toEqual({ suspendedAt: null, suspensionReason: null });
    expect(world.memory.changeLog.at(-1)).toMatchObject({
      companyId: world.company.id,
      userId: world.system.userId,
      entity: 'company',
      entityId: world.company.id,
      action: 'UPDATE',
      before: { status: 'SUSPENDED', suspensionReason: 'NONPAYMENT' },
      after: { status: 'ACTIVE', suspensionReason: null },
    });
    expect((await world.api().get('/api/v1/vehicles').set(world.bearer(world.admin.token))).status).toBe(200);

    // La otra, suspendida a mano: pagar no la reactiva.
    const manual = await world.month(world.other.id, '2026-12-01');
    world.suspend(world.other.id, 'MANUAL');
    await world.pay(manual);
    expect(world.statusOf(world.other.id)).toEqual(['SUSPENDED', 'MANUAL']);
  });

  it('[P-18] paying an active company that owed leaves it as it was', async () => {
    const world = await monthsWorld();
    const id = await world.month(world.company.id, '2026-12-01', 'UNPAID');
    const before = world.memory.changeLog.length;
    await world.pay(id);
    expect(world.statusOf(world.company.id)).toEqual(['ACTIVE', null]);
    expect(world.memory.changeLog.length).toBe(before + 1);
  });
});
