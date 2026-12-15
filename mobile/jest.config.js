/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/__tests__/**/*.test.ts?(x)'],
  // Runs after the test framework is installed, so it can register both module mocks and
  // beforeEach/afterEach resets of the mock state.
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  // transformIgnorePatterns come from the jest-expo preset, which already transpiles Expo and
  // React Native packages.
  coveragePathIgnorePatterns: ['/node_modules/', '/ios/', '/android/', '/.expo/', '/coverage/'],
  modulePathIgnorePatterns: ['<rootDir>/ios/', '<rootDir>/android/', '<rootDir>/.expo/'],
};
