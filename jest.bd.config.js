const base = require('./jest.config');

/** @type {import('jest').Config} */
module.exports = {
  ...base,
  roots: ['<rootDir>/tests/bd'],
  testPathIgnorePatterns: ['/node_modules/'],
  testTimeout: 180000,
};
