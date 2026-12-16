import { defineConfig } from 'vitest/config';

/** Lo que mide la cobertura del backend. El reporte que exige el mínimo es el combinado (vitest.coverage.config.ts). */
export const coverage = {
  provider: 'v8' as const,
  include: ['src/**/*.ts'],
  // index.ts solo arranca el servidor; lo que hace se prueba a través de createApp()
  exclude: ['src/index.ts', 'src/**/*.test.ts', 'src/generated/**'],
  reporter: ['text', 'lcov', 'json-summary'],
};

// Tests unitarios. Los de integración (con MySQL) van en tests/integration y usan vitest.integration.config.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['tests/integration/**', 'node_modules/**'],
    coverage,
  },
});
