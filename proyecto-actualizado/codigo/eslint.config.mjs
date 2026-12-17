import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Configuración única de ESLint para todo el monorepo.
export default tseslint.config(
  {
    ignores: [
      '**/node_modules',
      '**/dist',
      '**/coverage',
      '**/.expo',
      'app/android',
      'app/ios',
      'backend/src/generated',
      '**/.stryker-tmp',
      '**/reports',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': 'error',
    },
  },
  {
    files: ['backend/**/*.ts', 'shared/**/*.ts', 'database/**/*.ts', 'scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // Capas del backend: solo los repositories (y db/, que arma el cliente) usan Prisma (doc 8).
    files: ['backend/src/**/*.ts'],
    ignores: ['backend/src/repositories/**', 'backend/src/db/**', 'backend/src/index.ts', 'backend/src/generated/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/generated/prisma', '**/generated/prisma/**', '@prisma/*', '**/db/client', '**/db'],
              message: 'Prisma solo se usa en src/repositories. Pedile los datos a un repository.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['frontend/**/*.{ts,tsx}', 'app/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['**/*.config.{js,cjs,mjs,ts}', 'app/**/*.js'],
    languageOptions: { globals: globals.node },
  },
);
