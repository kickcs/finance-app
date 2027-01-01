// @ts-check
import eslint from '@eslint/js';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Остатки и операции пишет только проводка: запись мимо неё не двигает счёт или двигает дважды. */
const MONEY_WRITES = [
  {
    selector:
      "CallExpression[callee.object.property.name='transactionRepository'][callee.property.name=/^(saveMany|deleteMany|deleteByAccountId)$/]",
    message: 'Операции пишет и удаляет Posting (accounting/application/posting).',
  },
  {
    selector:
      "CallExpression[callee.object.property.name='accountBalanceRepository'][callee.property.name=/^(upsert|createMany|updateByDelta|delete|deleteByAccountId)$/]",
    message: 'Остатки двигает Posting (accounting/application/posting).',
  },
  {
    selector: 'CallExpression[callee.property.name=/^(applyDelta|credit|debit)$/]',
    message: 'Остатки двигает Posting (accounting/application/posting).',
  },
];

export default tseslint.config(
  {
    ignores: ['eslint.config.mjs'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
      sourceType: 'commonjs',
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-floating-promises': 'warn',
      '@typescript-eslint/no-unsafe-argument': 'warn',
      "prettier/prettier": "error",

      // Code quality
      'eqeqeq': ['error', 'always'],
      'prefer-const': 'error',
      'no-console': 'warn',
      'no-return-assign': 'error',
      'no-param-reassign': 'error',

      // TypeScript
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unnecessary-condition': 'warn',
      '@typescript-eslint/prefer-nullish-coalescing': 'warn',
      '@typescript-eslint/prefer-optional-chain': 'warn',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/return-await': ['error', 'in-try-catch'],
      '@typescript-eslint/no-confusing-void-expression': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/modules/**/*.ts'],
    ignores: [
      '**/*.spec.ts',
      'src/modules/accounting/application/posting/**',
      'src/modules/accounting/domain/aggregates/account/**',
      // Счёт удаляется вместе со своими операциями, демо-профиль создаётся с готовыми остатками.
      'src/modules/accounting/application/commands/delete-account/**',
      'src/modules/identity/application/services/demo-initialization.service.ts',
      // Прежние запросы /account-balances: фронтенд их не зовёт.
      'src/modules/accounting/application/commands/{upsert-balance,create-many-balances,update-balance-by-delta,delete-balance,delete-balances-by-account}/**',
    ],
    rules: { 'no-restricted-syntax': ['error', ...MONEY_WRITES] },
  },
);
