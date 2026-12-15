// Runs in every test file (setupFilesAfterEnv). Replaces native Expo modules with the controllable
// fakes in test-support/ and resets their state between tests.
import { cameraMock } from './test-support/cameraMock';
import { keyValueStoreMock } from './test-support/keyValueStoreMock';
import { localAuthenticationMock } from './test-support/localAuthenticationMock';
import { secureStoreMock } from './test-support/secureStoreMock';
import { resetDatabaseModuleStateForTests } from './src/storage/database';
import { sqliteAdapter } from './test-support/sqliteBetterSqlite3Adapter';

jest.mock(
  'expo-secure-store',
  () => require('./test-support/secureStoreMock').secureStoreModuleMock,
);
jest.mock(
  'expo-local-authentication',
  () => require('./test-support/localAuthenticationMock').localAuthenticationModuleMock,
);
jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  createAudioPlayer: jest.fn(() => ({
    seekTo: jest.fn(() => Promise.resolve()),
    play: jest.fn(),
    release: jest.fn(),
  })),
}));
jest.mock('expo-camera', () => require('./test-support/cameraMock').cameraModuleMock);
jest.mock('expo-crypto', () => require('./test-support/cryptoMock').cryptoModuleMock);
jest.mock(
  'expo-sqlite',
  () => require('./test-support/sqliteBetterSqlite3Adapter').expoSqliteModuleMock,
);
jest.mock(
  'expo-sqlite/kv-store',
  () => require('./test-support/keyValueStoreMock').keyValueStoreModuleMock,
);

beforeEach(() => {
  secureStoreMock.reset();
  localAuthenticationMock.reset();
  cameraMock.reset();
  keyValueStoreMock.reset();
});

afterEach(async () => {
  // Module state first: it closes its connection before the adapter deletes the files.
  await resetDatabaseModuleStateForTests();
  await sqliteAdapter.reset();
});
