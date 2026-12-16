import { describe, expect, it } from 'vitest';
import { createHealthService } from '../src/services/health.service';
import { testServices } from './helpers/app';

describe('health service', () => {
  it('[RNF-16] reports ok when the database answers', async () => {
    const service = createHealthService({ isDatabaseUp: async () => true });
    await expect(service.check()).resolves.toEqual({ status: 'ok', database: 'up' });
  });

  it('[RNF-16] reports degraded when the database does not answer', async () => {
    const service = createHealthService({ isDatabaseUp: async () => false });
    await expect(service.check()).resolves.toEqual({ status: 'degraded', database: 'down' });
  });

  it('builds every service from the repositories', async () => {
    const { services, memory } = testServices();
    await expect(services.health.check()).resolves.toMatchObject({ status: 'ok' });
    memory.setDatabaseUp(false);
    await expect(services.health.check()).resolves.toMatchObject({ status: 'degraded' });
  });
});
