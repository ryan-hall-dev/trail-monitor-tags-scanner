// `npm run test:live` only: the env-gated live API contract check (plan task 6.1). Never part of
// `npm test` / `npm run check`. Needs TMT_LIVE_API_BASE_URL, TMT_LIVE_ACTIVATION_CODE and
// TMT_LIVE_TEST_QR_TEXT in the shell environment (see README.md).
const baseJestConfig = require('./jest.config');

/** @type {import('jest').Config} */
module.exports = {
  ...baseJestConfig,
  testMatch: ['<rootDir>/__tests__/live/**/*.live.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
  testEnvironment: '<rootDir>/test-support/liveApiTestEnvironment.js',
};
