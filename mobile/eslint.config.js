// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintConfigPrettier = require('eslint-config-prettier/flat');

module.exports = defineConfig([
  expoConfig,
  eslintConfigPrettier,
  {
    // jest.mock factories must use require() because they are hoisted above imports.
    files: ['jest.setup.ts', '__tests__/**', 'test-support/**'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    ignores: ['ios/**', 'android/**', '.expo/**', 'node_modules/**', 'coverage/**', 'dist/**'],
  },
]);
