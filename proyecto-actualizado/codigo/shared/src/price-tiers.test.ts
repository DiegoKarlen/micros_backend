import { describe, expect, it } from 'vitest';
import { closePriceTierRequestSchema, createPriceTierRequestSchema } from './price-tiers';

const issues = (result: { error?: { issues: { message: string; path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => [issue.path.join('.'), issue.message]);
const tier = { minPassengers: 1, maxPassengers: 20, priceUsd: '120', validFrom: '2027-01-01' };

describe('price tiers (P-05)', () => {
  it('[P-05] amounts from 0 to 100000, the top not under the minimum, or none', () => {
    expect(createPriceTierRequestSchema.parse({ ...tier, priceUsd: ' 99.5 ' })).toEqual({ ...tier, priceUsd: '99.5' });
    expect(createPriceTierRequestSchema.parse({ ...tier, minPassengers: 0, maxPassengers: 0 })).toMatchObject({
      minPassengers: 0,
      maxPassengers: 0,
    });
    expect(createPriceTierRequestSchema.parse({ ...tier, maxPassengers: null }).maxPassengers).toBeNull();
    expect(createPriceTierRequestSchema.parse({ ...tier, maxPassengers: 100_000 }).maxPassengers).toBe(100_000);
    expect(issues(createPriceTierRequestSchema.safeParse({ ...tier, minPassengers: 21 }))).toEqual([
      ['maxPassengers', 'El tope tiene que ser igual o mayor que el mínimo.'],
    ]);
    for (const value of [-1, 0.5, 100_001, '2']) {
      expect(
        issues(createPriceTierRequestSchema.safeParse({ ...tier, maxPassengers: null, minPassengers: value })),
      ).toEqual([['minPassengers', 'Poné una cantidad de pasajeros, de 0 en adelante.']]);
    }
  });

  it('[P-05] the price in dollars with up to two decimals, and real dates', () => {
    for (const priceUsd of ['0', '12345678', '1.5', '1.55']) {
      expect(createPriceTierRequestSchema.parse({ ...tier, priceUsd }).priceUsd).toBe(priceUsd);
    }
    for (const priceUsd of ['123456789', '1.555', '1.', '-1', 'x1', '1x', 3]) {
      expect(issues(createPriceTierRequestSchema.safeParse({ ...tier, priceUsd }))).toEqual([
        ['priceUsd', 'Poné el precio en dólares, por ejemplo 120 o 99.50.'],
      ]);
    }
    expect(issues(createPriceTierRequestSchema.safeParse({ ...tier, validFrom: '2027-13-01' }))).toEqual([
      ['validFrom', 'Elegí una fecha.'],
    ]);
    expect(closePriceTierRequestSchema.parse({ validTo: '2027-06-30' })).toEqual({ validTo: '2027-06-30' });
    expect(issues(closePriceTierRequestSchema.safeParse({}))).toEqual([['validTo', 'Elegí una fecha.']]);
  });
});
