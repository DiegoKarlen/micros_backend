import { Writable } from 'node:stream';
import { createApp, type AppDeps } from '../../src/app';
import { loadConfig, type Config } from '../../src/config/env';
import { createLogger } from '../../src/lib/logger';
import type { Services } from '../../src/services';

export const TEST_DATABASE_URL = 'mysql://user:secret@127.0.0.1:3306/micros_test';

export function testConfig(overrides: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, ...overrides });
}

/** Logger que guarda cada línea en `lines`, para revisar qué se escribió. */
export function memoryLogger() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      callback();
    },
  });
  return { logger: createLogger('info', stream), lines };
}

export function fakeServices(overrides: Partial<Services> = {}): Services {
  return {
    health: { check: async () => ({ status: 'ok', database: 'up' }) },
    ...overrides,
  };
}

export function testApp(deps: Partial<AppDeps> = {}) {
  const { logger } = memoryLogger();
  return createApp({ config: testConfig(), logger, services: fakeServices(), ...deps });
}
