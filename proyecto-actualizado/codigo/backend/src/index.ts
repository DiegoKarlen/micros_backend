import { existsSync } from 'node:fs';
import { createApp } from './app';
import { loadConfig } from './config/env';
import { createPrismaClient } from './db/client';
import { systemClock } from './lib/clock';
import { createJobs } from './jobs';
import { createLogger } from './lib/logger';
import { createMailer } from './lib/mailer';
import { createPlaceFinder } from './lib/places';
import { createRouteDistances } from './lib/route-distances';
import { createScheduler } from './lib/scheduler';
import { createShutdown } from './lib/shutdown';
import { createRepositories } from './repositories';
import { createServices } from './services';

// En desarrollo la configuración sale de backend/.env; en producción, de las variables del entorno.
if (process.env.NODE_ENV !== 'production' && existsSync('.env')) {
  process.loadEnvFile('.env');
}

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const prisma = createPrismaClient(config.DATABASE_URL);
const mailer = createMailer(config, logger, { logBody: config.NODE_ENV === 'development' });
const maps = { fetch: (url: string, init: RequestInit) => fetch(url, init), logger };
const services = createServices(createRepositories(prisma), {
  config,
  mailer,
  places: createPlaceFinder(config, maps),
  distances: createRouteDistances(config, maps),
  // El servicio de push está pendiente de elegir (N-09): mientras tanto, los avisos quedan en la bandeja.
  push: null,
  logger,
  clock: systemClock,
});

const server = createApp({ config, logger, services }).listen(config.PORT, () => {
  logger.info({ port: config.PORT, env: config.NODE_ENV }, 'MICROS API listening');
});

// Tareas programadas (doc 8): con JOBS_ENABLED=false este servidor no las corre.
const scheduler = createScheduler({ jobs: createJobs(services, config), clock: systemClock, logger });
if (config.JOBS_ENABLED) scheduler.start();

const shutdown = createShutdown({
  server,
  disconnect: async () => {
    scheduler.stop();
    await prisma.$disconnect();
  },
  logger,
});
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
