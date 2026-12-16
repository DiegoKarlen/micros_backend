import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// En desarrollo la conexión sale de backend/.env; en el CI, de la variable DATABASE_URL.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
