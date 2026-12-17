import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { coverage } from './vitest.config';

// Tests de integración contra MySQL real (DATABASE_URL_TEST). En desarrollo la URL sale de backend/.env.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    // Todos los archivos usan la misma base: corren de a uno
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    coverage,
  },
});
