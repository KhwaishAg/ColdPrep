import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import nextPlugin from '@next/eslint-plugin-next';
import prettier from 'eslint-config-prettier';

/**
 * One flat config for the whole monorepo. Each package runs `eslint .`; ESLint
 * walks up to this file, so rules stay in one place and scoping is done with
 * `files` globs instead of duplicated per-package configs.
 */
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/coverage/**',
      '**/generated/**',
      '**/playwright-report/**',
      '**/test-results/**',
      'packages/db/prisma/migrations/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.es2023 },
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'smart'],
      'no-implicit-coercion': 'error',
      'prefer-const': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      // NFR-013: secrets must never reach the logs. Catching the obvious
      // offenders at lint time is cheaper than catching them in review.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.name='console'][callee.property.name=/^(log|info|debug)$/]",
          message: 'Use the structured logger (NFR-013), not console.',
        },
      ],
    },
  },

  // NestJS leans on decorators and parameter properties.
  {
    files: ['apps/api/**/*.ts', 'apps/worker/**/*.ts'],
    rules: {
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/interface-name-prefix': 'off',
      /*
       * Off here, and it has to stay off.
       *
       * Nest resolves a constructor dependency from the `design:paramtypes`
       * metadata TypeScript emits, which carries the class as a runtime value.
       * A type-only import erases that value, and the rule's autofix cannot
       * tell an injected service from an ordinary type — so it rewrites
       * `import { PrismaService }` to `import type { PrismaService }` and the
       * application stops booting with "argument Function at index [0]".
       * A lint rule must not be able to break dependency injection.
       */
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },

  // Web app: React + Next.
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, '@next/next': nextPlugin },
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      // App Router only; this rule looks for a pages/ directory.
      '@next/next/no-html-link-for-pages': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="style"]',
          message: 'Use Tailwind classes or a design token, not inline styles.',
        },
      ],
    },
  },

  // Tests and config files get a looser leash.
  {
    files: [
      '**/*.spec.ts',
      '**/*.test.ts',
      '**/*.spec.tsx',
      '**/*.test.tsx',
      '**/e2e/**/*.ts',
      '**/e2e/**/*.mjs',
      '**/*.config.{ts,mts,mjs,js}',
      'packages/db/prisma/seed.ts',
      'packages/db/prisma/seed-intelligence.ts',
      'packages/db/prisma/seed-inbox.ts',
      'packages/db/prisma/seed-preparation.ts',
      'packages/db/prisma/seed-memory.ts',
      'scripts/**/*.mjs',
    ],
    rules: {
      'no-console': 'off',
      'no-restricted-syntax': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  prettier,
);
