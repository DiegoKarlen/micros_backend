import { defineConfig } from 'vitest/config';

// Tests de integración contra MySQL (DATABASE_URL). Llegan en la Fase 2.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    passWithNoTests: true,
    fileParallelism: false,
  },
});
