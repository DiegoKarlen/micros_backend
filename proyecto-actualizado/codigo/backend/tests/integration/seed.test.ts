import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_PARAMETERS, seed } from '../../prisma/seed';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { verifyPassword } from '../../src/utils/password';
import { freshMigratedDatabase } from './helpers/database';

const PASSWORD = 'seed-test-password';

async function countAll(client: PrismaClient): Promise<Record<string, number>> {
  const tables = await client.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations' ORDER BY table_name`;
  const counts: Record<string, number> = {};
  for (const { name } of tables) {
    const rows = await client.$queryRawUnsafe<{ total: bigint }[]>(`SELECT COUNT(*) AS total FROM \`${name}\``);
    counts[name] = Number(rows[0]?.total);
  }
  return counts;
}

describe('development seed', () => {
  let client: PrismaClient;

  beforeAll(async () => {
    ({ client } = await freshMigratedDatabase());
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  it('loads the example company, its people, routes and the system data', async () => {
    await expect(seed(client, PASSWORD)).resolves.toBe(true);

    expect(await client.company.count()).toBe(1);
    const company = await client.company.findFirstOrThrow();
    expect(company.billingDay).toBe(company.createdAt.getUTCDate());
    expect(await client.user.count({ where: { isSystemAdmin: true } })).toBe(1);
    expect(await client.companyMember.count({ where: { role: 'ADMIN' } })).toBe(1);
    expect(await client.companyMember.count({ where: { role: 'DRIVER' } })).toBe(2);
    expect(await client.family.count()).toBe(4);
    expect(await client.passenger.count({ where: { status: 'READY' } })).toBe(6);
    expect(await client.destination.count()).toBe(2);
    expect(await client.route.count({ where: { status: 'ACTIVE' } })).toBe(2);
    expect(await client.weeklyPlan.count()).toBe(6 * 5 * 2);
    expect(await client.priceTier.count()).toBe(3);
    expect(await client.parameter.count()).toBe(DEFAULT_PARAMETERS.length);

    const users = await client.user.findMany();
    expect(users.every((user) => user.email?.endsWith('.local'))).toBe(true);
    await expect(verifyPassword(PASSWORD, users[0]!.passwordHash!)).resolves.toBe(true);
  });

  it('[R-05] links the outbound route with its return, with stops in order', async () => {
    const routes = await client.route.findMany({ include: { stops: { orderBy: { sortOrder: 'asc' } } } });
    const outbound = routes.find((route) => route.direction === 'OUTBOUND')!;
    const inbound = routes.find((route) => route.direction === 'RETURN')!;
    expect(outbound.pairedRouteId).toBe(inbound.id);
    expect(inbound.pairedRouteId).toBe(outbound.id);
    expect(outbound.stops.map((stop) => stop.sortOrder)).toEqual([1, 2, 3, 4]);
    expect(inbound.stops.map((stop) => stop.addressLine)).toEqual(
      [...outbound.stops].reverse().map((stop) => stop.addressLine),
    );
  });

  it('is idempotent: a second run duplicates nothing', async () => {
    const before = await countAll(client);
    await expect(seed(client, PASSWORD)).resolves.toBe(false);
    expect(await countAll(client)).toEqual(before);
  });
});
