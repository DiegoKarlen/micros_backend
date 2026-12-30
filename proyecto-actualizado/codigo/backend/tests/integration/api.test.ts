import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorResponseSchema, healthResponseSchema } from '@micros/shared';
import { createApp } from '../../src/app';
import { createPrismaClient } from '../../src/db/client';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { messages } from '../../src/lib/errors';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { companyWhere } from '../../src/repositories/company-scope';
import { createRepositories } from '../../src/repositories';
import { createServices } from '../../src/services';
import { memoryLogger, testConfig } from '../helpers/app';
import { freshMigratedDatabase } from './helpers/database';

function appFor(client: PrismaClient, url: string) {
  const { logger } = memoryLogger();
  return createApp({
    config: testConfig({ DATABASE_URL: url }),
    logger,
    services: createServices(createRepositories(client), {
      config: testConfig(),
      mailer: new MemoryMailer(),
      places: new MemoryPlaceFinder(),
      distances: new MemoryRouteDistances(),
      push: null,
      logger,
      clock: () => new Date(),
    }),
  });
}

describe('API against MySQL', () => {
  let client: PrismaClient;
  let url: string;

  beforeAll(async () => {
    ({ client, url } = await freshMigratedDatabase());
  });

  afterAll(async () => {
    await client?.$disconnect();
  });

  it('[RNF-16] GET /api/v1/health answers 200 with the database up', async () => {
    const response = await request(appFor(client, url)).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(response.body)).toEqual({ status: 'ok', database: 'up' });
  });

  it('[RNF-16] GET /api/v1/health answers 503 when the database does not answer', async () => {
    const unreachable = new URL(url);
    unreachable.port = '1';
    const down = createPrismaClient(unreachable.toString());
    try {
      const response = await request(appFor(down, unreachable.toString())).get('/api/v1/health');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({ status: 'degraded', database: 'down' });
    } finally {
      await down.$disconnect();
    }
  });

  it('[UX-09] an unknown route answers 404 in the doc 8 format', async () => {
    const response = await request(appFor(client, url)).get('/api/v1/no-such-resource/999');

    expect(response.status).toBe(404);
    expect(errorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'NOT_FOUND', message: messages.notFound },
    });
  });

  it('[RN-08] a query with the company scope only sees rows of the active company', async () => {
    const companies = await Promise.all(
      [1, 2].map((n) =>
        client.company.create({
          data: {
            name: `Empresa ${n}`,
            country: 'UY',
            timeZone: 'America/Montevideo',
            taxId: `SCOPE${n}`,
            contactName: 'Contacto',
            contactPhone: '099000000',
            contactEmail: `scope${n}@test.local`,
            billingDay: 1,
          },
        }),
      ),
    );
    const [mine, other] = companies as [(typeof companies)[0], (typeof companies)[0]];
    await client.vehicle.create({ data: { companyId: mine.id, licensePlate: 'AAA1111', seats: 20 } });
    const foreign = await client.vehicle.create({
      data: { companyId: other.id, licensePlate: 'BBB2222', seats: 20 },
    });

    const scope = { companyId: mine.id };
    const visible = await client.vehicle.findMany({ where: companyWhere(scope) });
    expect(visible.map((vehicle) => vehicle.licensePlate)).toEqual(['AAA1111']);
    expect(await client.vehicle.findFirst({ where: companyWhere(scope, { id: foreign.id }) })).toBeNull();
  });
});
