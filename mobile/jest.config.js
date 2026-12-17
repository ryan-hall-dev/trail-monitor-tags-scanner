// Pin the time zone so local-day and DST tests are deterministic on every machine. Set at config
// load, before Jest spawns its workers, so every worker inherits it (Node also applies a runtime
// TZ change in this process for --runInBand). Europe/London has a clock change on 2026-03-29.
process.env.TZ = 'Europe/London';

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  // Live API tests call the real backend and spend a one-time code: only `npm run test:live`
  // (jest.live.config.js) runs them.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/__tests__/live/'],
  // Runs after the test framework is installed, so it can register both module mocks and
  // beforeEach/afterEach resets of the mock state.
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // transformIgnorePatterns come from the jest-expo preset, which already transpiles Expo and
  // React Native packages.
  coveragePathIgnorePatterns: ['/node_modules/', '/ios/', '/android/', '/.expo/', '/coverage/'],
  modulePathIgnorePatterns: ['<rootDir>/ios/', '<rootDir>/android/', '<rootDir>/.expo/'],
};
