import { describe, expect, it } from 'vitest';
import { companyWorld } from './helpers/companies';

async function adminWorld() {
  const world = companyWorld();
  const admin = await world.systemAdmin();
  const get = (path: string) => world.api().get(`/api/v1/admin/companies${path}`).set(world.bearer(admin.token));
  const unpaid = (companyId: bigint, dueOn: string, status?: 'PAID' | 'IN_PROGRESS') =>
    world.memory.periods.push({
      id: BigInt(world.memory.periods.length + 1000),
      companyId,
      startsOn: dueOn,
      endsOn: dueOn,
      dueOn,
      priceTierId: 1n,
      peakPassengers: 1,
      amountUsd: '30.00',
      ...(status && { status }),
    });
  return { ...world, get, unpaid };
}

const names = (body: { data: { name: string }[] }) => body.data.map((one) => one.name);

describe('empresas para el administrador del sistema (P-03)', () => {
  it('[P-03] lists every company with its status, membership, active passengers and drivers', async () => {
    const world = await adminWorld();
    const norte = world.memory.createCompany({ name: 'Norte', status: 'SUSPENDED' });
    // Activos: activados y no dados de baja (RN-10).
    world.memory.addPassenger(world.company.id, { activatedAt: new Date('2026-12-01T00:00:00Z'), status: 'READY' });
    world.memory.addPassenger(world.company.id, { activatedAt: new Date('2026-12-01T00:00:00Z'), status: 'READY' });
    world.memory.addPassenger(world.company.id, { activatedAt: null, status: 'WAITING_FOR_FAMILY' });
    world.memory.addPassenger(world.company.id, { activatedAt: new Date('2026-12-01T00:00:00Z'), status: 'INACTIVE' });
    await world.userWith(['DRIVER']);
    const gone = await world.userWith(['DRIVER']);
    world.memory.users.find((one) => one.id === gone.userId)!.status = 'DELETED';
    const off = await world.userWith(['DRIVER']);
    world.memory.members.find((one) => one.userId === off.userId)!.status = 'INACTIVE';
    await world.userWith(['ADMIN']);
    await world.userWith(['DRIVER'], norte.id);

    const response = await world.get('');
    expect(response.status).toBe(200);
    // companyWorld trae además «Otra empresa», para los tests de aislamiento.
    expect(names(response.body)).toEqual(['Norte', 'Otra empresa', 'Transportes Sur']);
    expect(response.body.data.filter((one: { name: string }) => one.name !== 'Otra empresa')).toEqual([
      expect.objectContaining({
        id: norte.id.toString(),
        name: 'Norte',
        status: 'SUSPENDED',
        activePassengers: 0,
        drivers: 1,
        membership: { standing: 'UP_TO_DATE', overdueSince: null },
      }),
      expect.objectContaining({
        id: world.company.id.toString(),
        name: 'Transportes Sur',
        activePassengers: 2,
        drivers: 1,
      }),
    ]);
    expect((await world.get(`/${norte.id}`)).body).toEqual(response.body.data[0]);
    expect((await world.get('/999')).status).toBe(404);
  });

  it('[P-03] [P-16] overdue: a month unpaid whose due day already passed in its time zone', async () => {
    const world = await adminWorld();
    // Son las 12:00 UTC del 16/12: en Montevideo, las 9 del 16; en Kiritimati (UTC+14), las 2 del 17.
    const sur = world.company.id;
    const lejos = world.memory.createCompany({ name: 'Lejos', timeZone: 'Pacific/Kiritimati' });
    const pagada = world.memory.createCompany({ name: 'Pagada' });
    world.unpaid(sur, '2026-12-16');
    world.unpaid(lejos.id, '2026-12-16');
    world.unpaid(pagada.id, '2026-11-01', 'PAID');
    world.unpaid(pagada.id, '2027-01-01', 'IN_PROGRESS');
    const standing = async (query = '') =>
      (await world.get(query)).body.data
        .filter((one: { name: string }) => one.name !== 'Otra empresa')
        .map((one: { name: string; membership: object }) => [one.name, one.membership]);
    expect(await standing()).toEqual([
      ['Lejos', { standing: 'OVERDUE', overdueSince: '2026-12-16' }],
      ['Pagada', { standing: 'UP_TO_DATE', overdueSince: null }],
      ['Transportes Sur', { standing: 'UP_TO_DATE', overdueSince: null }],
    ]);
    // Con dos meses sin pagar, el más viejo.
    world.unpaid(sur, '2026-11-16');
    expect(
      (await standing('?membership=OVERDUE')).map(([name, membership]: [string, object]) => [name, membership]),
    ).toEqual([
      ['Lejos', { standing: 'OVERDUE', overdueSince: '2026-12-16' }],
      ['Transportes Sur', { standing: 'OVERDUE', overdueSince: '2026-11-16' }],
    ]);
    expect(names((await world.get('?membership=UP_TO_DATE')).body)).toEqual(['Otra empresa', 'Pagada']);
  });

  it('[P-03] filters by status, and validates the filters', async () => {
    const world = await adminWorld();
    world.memory.createCompany({ name: 'Baja', status: 'INACTIVE' });
    world.memory.createCompany({ name: 'Prueba', status: 'TRIAL' });
    expect(names((await world.get('?status=INACTIVE')).body)).toEqual(['Baja']);
    expect(names((await world.get('?status=TRIAL&membership=UP_TO_DATE')).body)).toEqual(['Prueba']);
    expect((await world.get('?status=OTRO')).body.error.fields).toEqual({ status: 'Elegí un estado de empresa.' });
    expect((await world.get('?membership=DEBE')).body.error.fields).toEqual({ membership: 'Elegí al día o vencida.' });
  });
});
