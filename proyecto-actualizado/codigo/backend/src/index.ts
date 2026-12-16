import { existsSync } from 'node:fs';
import { createApp } from './app';
import { loadConfig } from './config/env';
import { createPrismaClient } from './db/client';
import { createLogger } from './lib/logger';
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
const services = createServices(createRepositories(prisma));

const server = createApp({ config, logger, services }).listen(config.PORT, () => {
  logger.info({ port: config.PORT, env: config.NODE_ENV }, 'MICROS API listening');
});

const shutdown = createShutdown({ server, disconnect: () => prisma.$disconnect(), logger });
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
