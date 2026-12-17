// Mutation testing (Stryker): cambia el código de a un mutante y se fija si algún test lo detecta.
// Mide si los tests revisan el comportamiento de verdad, no solo si pasan por las líneas.
// Completo: pnpm test:mutation. En el CI, solo los archivos que cambia el PR (scripts/mutation-changed.mjs).
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.config.ts' },
  plugins: ['@stryker-mutator/vitest-runner'],
  mutate: ['src/services/**/*.ts', 'src/lib/**/*.ts', '!src/**/*.test.ts'],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'html', 'json', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  thresholds: { high: 90, low: 80, break: 80 },
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
  timeoutMS: 20_000,
};
