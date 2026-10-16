const base = require('./jest.config');

/** @type {import('jest').Config} */
module.exports = {
  ...base,
  roots: ['<rootDir>/tests/bd'],
  testPathIgnorePatterns: ['/node_modules/'],
  globalSetup: '<rootDir>/tests/bd/prepararBase.ts',
  setupFiles: ['<rootDir>/tests/bd/entorno.ts'],
  testSequencer: '<rootDir>/tests/bd/secuenciador.js',
  testTimeout: 180000,
};
