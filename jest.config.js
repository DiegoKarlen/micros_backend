/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  // Los tests de base de datos corren aparte con `npm run test:bd` (necesitan MySQL).
  testPathIgnorePatterns: ['/node_modules/', '/tests/bd/'],
  // El cliente generado por Prisma importa con extensión .js
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
