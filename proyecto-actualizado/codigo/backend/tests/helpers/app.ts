import { memoryRealtime } from './realtime';
import { MemoryPushSender } from '../../src/lib/push';
import { Writable } from 'node:stream';
import { createApp, type AppDeps } from '../../src/app';
import { loadConfig, type Config } from '../../src/config/env';
import { createLogger } from '../../src/lib/logger';
import { MemoryMailer } from '../../src/lib/mailer';
import { MemoryPlaceFinder } from '../../src/lib/places';
import { MemoryRouteDistances } from '../../src/lib/route-distances';
import { createRateLimiter } from '../../src/middleware/rate-limit';
import { createServices, type Services } from '../../src/services';
import { memoryRepositories } from './memory-repositories';

export const TEST_DATABASE_URL = 'mysql://user:secret@127.0.0.1:3306/micros_test';
export const TEST_JWT_SECRET = 'test-secret-with-at-least-32-characters!!';

export function testConfig(overrides: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({ NODE_ENV: 'test', DATABASE_URL: TEST_DATABASE_URL, JWT_SECRET: TEST_JWT_SECRET, ...overrides });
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

/** Reloj que avanza solo cuando el test lo pide. */
export function testClock(start = new Date('2026-12-16T12:00:00Z')) {
  let now = start.getTime();
  const clock = () => new Date(now);
  clock.advance = (ms: number) => {
    now += ms;
  };
  return clock;
}

/** Services reales sobre repositories en memoria, con bandeja de mails y reloj de prueba. */
export function testServices(config: Config = testConfig()) {
  const memory = memoryRepositories();
  const mailer = new MemoryMailer();
  const clock = testClock();
  const { logger, lines } = memoryLogger();
  // Nunca sale a internet: los lugares se cargan en `places.places`.
  const places = new MemoryPlaceFinder();
  const distances = new MemoryRouteDistances();
  const push = new MemoryPushSender();
  const live = memoryRealtime();
  const services = createServices(memory.repositories, {
    config,
    mailer,
    places,
    distances,
    push,
    logger,
    clock,
    realtime: live.realtime,
  });
  return { services, memory, mailer, places, distances, push, clock, logger, logLines: lines, realtime: live };
}

export function fakeServices(overrides: Partial<Services> = {}): Services {
  return { ...testServices().services, ...overrides };
}

/** Limitadores sin tope, para que los tests de flujo no choquen con el rate limiting. */
export const unlimited = () => ({
  general: createRateLimiter({ windowMs: 60_000, max: 1_000_000 }),
  strict: createRateLimiter({ windowMs: 60_000, max: 1_000_000 }),
});

export function testApp(deps: Partial<AppDeps> = {}) {
  const { logger } = memoryLogger();
  return createApp({ config: testConfig(), logger, services: fakeServices(), ...deps });
}
