import { describe, expect, it } from 'vitest';
import { companyWorld } from './helpers/companies';

async function tierWorld() {
  const world = companyWorld();
  const admin = await world.systemAdmin();
  const as = world.bearer(admin.token);
  const api = {
    list: () => world.api().get('/api/v1/admin/price-tiers').set(as),
    create: (body: object) => world.api().post('/api/v1/admin/price-tiers').set(as).send(body),
    close: (id: string, validTo: string) =>
      world.api().post(`/api/v1/admin/price-tiers/${id}/close`).set(as).send({ validTo }),
  };
  const tier = (minPassengers: number, maxPassengers: number | null, validFrom = '2027-01-01', priceUsd = '120') => ({
    minPassengers,
    maxPassengers,
    priceUsd,
    validFrom,
  });
  return { ...world, tiers: api, tier };
}

describe('franjas de precio (P-05, RN-11)', () => {
  it('[P-05] creates tiers with their range, monthly price in dollars and start, and lists them', async () => {
    const world = await tierWorld();
    const first = await world.tiers.create({ ...world.tier(1, 20), priceUsd: ' 99.5 ' });
    expect(first.status).toBe(201);
    expect(first.body).toEqual({
      id: first.body.id,
      minPassengers: 1,
      maxPassengers: 20,
      priceUsd: '99.50',
      validFrom: '2027-01-01',
      validTo: null,
    });
    await world.tiers.create(world.tier(21, null, '2027-01-01', '200'));
    await world.tiers.create(world.tier(0, 0, '2027-01-01', '0'));
    expect(
      (await world.tiers.list()).body.data.map((one: { minPassengers: number; priceUsd: string }) => [
        one.minPassengers,
        one.priceUsd,
      ]),
    ).toEqual([
      [0, '0.00'],
      [1, '99.50'],
      [21, '200.00'],
    ]);
  });

  it('[RN-11] two tiers never cover the same amount on the same day', async () => {
    const world = await tierWorld();
    const current = await world.tiers.create(world.tier(1, 20));
    await world.tiers.create(world.tier(41, null));
    for (const [min, max] of [
      [20, 30],
      [1, 20],
      [5, 6],
      [0, 1],
      [30, 41],
      [0, null],
      [100, null],
    ] as const) {
      const response = await world.tiers.create(world.tier(min, max, '2030-01-01'));
      expect(response.status, `${min}-${max}`).toBe(409);
      expect(response.body.error).toEqual({
        code: 'PRICE_TIER_OVERLAP',
        message:
          'Esa franja se cruza con otra vigente para las mismas cantidades. Para cambiar un precio, cerrá la franja actual y creá otra desde el día siguiente.',
      });
    }
    // Entre las dos queda lugar.
    expect((await world.tiers.create(world.tier(21, 40))).status).toBe(201);
    expect(world.memory.priceTiers).toHaveLength(3);

    // Para cambiar un precio: se cierra la actual y se crea otra desde el día siguiente.
    const closed = await world.tiers.close(current.body.id, '2027-06-30');
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ id: current.body.id, validTo: '2027-06-30' });
    expect((await world.tiers.create(world.tier(1, 20, '2027-06-30', '150'))).status).toBe(409);
    expect((await world.tiers.create(world.tier(1, 20, '2027-07-01', '150'))).status).toBe(201);
    // La cerrada sigue en la lista, después de la nueva.
    expect(
      (await world.tiers.list()).body.data
        .filter((one: { minPassengers: number }) => one.minPassengers === 1)
        .map((one: { validFrom: string; validTo: string | null }) => [one.validFrom, one.validTo]),
    ).toEqual([
      ['2027-07-01', null],
      ['2027-01-01', '2027-06-30'],
    ]);
  });

  it('[RN-11] closing: once, not before it starts, and only one that exists', async () => {
    const world = await tierWorld();
    const { body } = await world.tiers.create(world.tier(1, 20));
    const early = await world.tiers.close(body.id, '2026-12-31');
    expect(early.status).toBe(400);
    expect(early.body.error.code).toBe('VALIDATION_ERROR');
    expect(early.body.error.fields).toEqual({ validTo: 'El último día no puede ser antes de que empiece la franja.' });
    // El mismo día en que empieza sí: vale un día.
    expect((await world.tiers.close(body.id, '2027-01-01')).status).toBe(200);
    const again = await world.tiers.close(body.id, '2027-02-01');
    expect(again.status).toBe(409);
    expect(again.body.error).toEqual({ code: 'PRICE_TIER_CLOSED', message: 'Esa franja ya está cerrada.' });
    expect(world.memory.priceTiers[0]!.validTo).toBe('2027-01-01');
    expect((await world.tiers.close('999', '2027-02-01')).status).toBe(404);
  });

  it('[P-05] validates the amounts, the price and the dates', async () => {
    const world = await tierWorld();
    const fields = async (body: object) => (await world.tiers.create(body)).body.error.fields;
    expect(await fields({ ...world.tier(5, 4) })).toEqual({
      maxPassengers: 'El tope tiene que ser igual o mayor que el mínimo.',
    });
    expect((await world.tiers.create(world.tier(5, 5))).status).toBe(201);
    for (const minPassengers of [-1, 1.5, '3', 100_001]) {
      expect(await fields({ ...world.tier(1, null), minPassengers })).toEqual({
        minPassengers: 'Poné una cantidad de pasajeros, de 0 en adelante.',
      });
    }
    for (const priceUsd of ['', '-1', '1.555', 'diez', '123456789', 12]) {
      expect(await fields({ ...world.tier(1, null), priceUsd })).toEqual({
        priceUsd: 'Poné el precio en dólares, por ejemplo 120 o 99.50.',
      });
    }
    expect(await fields({ ...world.tier(1, null), validFrom: '2027-02-30' })).toEqual({
      validFrom: 'Elegí una fecha.',
    });
    const { body } = await world.tiers.create(world.tier(100, null, '2027-01-01', '12345678.99'));
    expect(body.priceUsd).toBe('12345678.99');
    expect((await world.tiers.close(body.id, 'mañana')).body.error.fields).toEqual({ validTo: 'Elegí una fecha.' });
  });
});
