import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { freshMigratedDatabase, prisma } from './helpers/database';

describe('initial migration', () => {
  let client: PrismaClient;
  let url: string;

  beforeAll(async () => {
    ({ url, client } = await freshMigratedDatabase());
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  it('[RN-08] applies cleanly on an empty database and creates the 43 tables of doc 7', async () => {
    const rows = await client.$queryRaw<{ name: string }[]>`
      SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'`;
    expect(rows).toHaveLength(43);
    const applied = await client.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*) AS total FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    expect(Number(applied[0]?.total)).toBeGreaterThanOrEqual(1);
  });

  it('matches schema.prisma: there is no change without its migration', () => {
    // --exit-code: 0 si no hay diferencias, 2 si las hay (execFileSync falla)
    expect(() =>
      prisma(
        ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'],
        url,
      ),
    ).not.toThrow();
  });

  it('[RNF-19] stores dates with time as DATETIME(3) and dates without time as DATE', async () => {
    const rows = await client.$queryRaw<{ column_name: string; column_type: string }[]>`
      SELECT column_name AS column_name, column_type AS column_type FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'
        AND RIGHT(column_name, 3) IN ('_at', '_on')`;
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const expected = row.column_name.endsWith('_at') ? 'datetime(3)' : 'date';
      expect(`${row.column_name}: ${row.column_type}`).toBe(`${row.column_name}: ${expected}`);
    }
  });
});
