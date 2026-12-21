// `npm run test:live` only: the env-gated live API contract check (plan task 6.1). Never part of
// `npm test` / `npm run check`. Needs TMT_LIVE_API_BASE_URL and TMT_LIVE_ACTIVATION_CODE in the shell
// environment; TMT_LIVE_TEST_QR_TEXT is optional (unset skips the lookup and the roster tag-hash check).
// See README.md.
const baseJestConfig = require('./jest.config');

/** @type {import('jest').Config} */
module.exports = {
  ...baseJestConfig,
  testMatch: ['<rootDir>/__tests__/live/**/*.live.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
  testEnvironment: '<rootDir>/test-support/liveApiTestEnvironment.js',
};
