import { defineConfig } from 'vitest/config';
import { coverage } from './vitest.config';

/**
 * Cobertura combinada: une la de los tests unitarios con la de los de integración contra MySQL
 * (pnpm test:coverage:all). Es la que exige el mínimo de 90 % de líneas y ramas; además,
 * scripts/coverage-ratchet.mjs no deja que baje respecto de main.
 */
export default defineConfig({
  test: {
    coverage: { ...coverage, reportsDirectory: 'coverage', thresholds: { lines: 90, branches: 90 } },
  },
});
