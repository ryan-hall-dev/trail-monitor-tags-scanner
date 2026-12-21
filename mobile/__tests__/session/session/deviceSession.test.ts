import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

import type { ApiClient, ActivateDeviceRequest } from '../../../src/api/ApiClient';
import { ActivationCodeRejectedError, NetworkError } from '../../../src/api/errors';
import { FakeApiClient } from '../../../src/api/fake/FakeApiClient';
import { DEMO_ACCEPTED_ACTIVATION_CODE } from '../../../src/api/fake/fixtures';
import {
  acknowledgeRevokedNotice,
  activateDevice,
  DeviceAlreadyActivatedError,
  DeviceNotActivatedError,
  FALLBACK_DEVICE_NAME,
  getAuthenticationCredentials,
  getCurrentSessionGeneration,
  initializeDeviceSession,
  isSessionGenerationCurrent,
  registerDeviceWipeListener,
  resetDeviceSessionForTests,
  wipeDevice,
} from '../../../src/session/deviceSession';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import * as databaseModule from '../../../src/storage/database';
import {
  closeDatabase,
  DATABASE_FILE_NAME,
  DatabaseWipedError,
  openEncryptedDatabase,
} from '../../../src/storage/database';
import { insertScanSnapshot, listToday } from '../../../src/storage/historyRepository';
import { findByHash, getRosterMeta, replaceRoster } from '../../../src/storage/rosterRepository';
import * as secureCredentialsModule from '../../../src/storage/secureCredentials';
import {
  createAndStoreDatabaseKey,
  deleteDatabaseKey,
  deleteDeviceCredentials,
  hasDatabaseKey,
  loadDeviceCredentials,
  readDatabaseKey,
  saveDeviceCredentials,
} from '../../../src/storage/secureCredentials';
import {
  getSettings,
  hasCompletedFirstRun,
  isRevokedNoticePending,
  markFirstRunCompleted,
  setRevokedNoticePending,
  setSetting,
} from '../../../src/storage/settingsStorage';
import { keyValueStoreMock } from '../../../test-support/keyValueStoreMock';
import { localAuthenticationMock } from '../../../test-support/localAuthenticationMock';
import { secureStoreMock } from '../../../test-support/secureStoreMock';
import { sqliteAdapter } from '../../../test-support/sqliteBetterSqlite3Adapter';

const mockDeviceState: { modelName: string | null; deviceName: string | null } = {
  modelName: null,
  deviceName: null,
};
jest.mock('expo-device', () => ({
  __esModule: true,
  get modelName() {
    return mockDeviceState.modelName;
  },
  get deviceName() {
    return mockDeviceState.deviceName;
  },
}));

const SAMPLE_CREDENTIALS = {
  scannerUuid: '00000000-0000-4000-8000-000000000001',
  authenticationToken: 'sample-device-credential',
};
const SAMPLE_ROSTER_ENTRY = {
  qrIdHash: 'a'.repeat(64),
  riderName: 'Rider A',
  clubName: 'Club A',
  tagStatus: 'valid',
};
const SAMPLE_ROSTER_META = {
  validUntil: '2026-12-20T00:00:00.000Z',
  syncedAt: '2026-12-15T08:00:00.000Z',
  clubName: 'Club A',
};

function createStubApiClient(): ApiClient & { activateDevice: jest.Mock } {
  return {
    activateDevice: jest.fn(async () => ({ ...SAMPLE_CREDENTIALS })),
    lookupTag: jest.fn(async () => {
      throw new Error('not used');
    }),
    downloadRoster: jest.fn(async () => {
      throw new Error('not used');
    }),
    reportTag: jest.fn(async () => {
      throw new Error('not used');
    }),
  };
}

async function seedStoredActivatedDevice(): Promise<void> {
  markFirstRunCompleted();
  await saveDeviceCredentials(SAMPLE_CREDENTIALS);
  await openEncryptedDatabase();
  await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
  await closeDatabase();
}

async function activateWithStubApi(): Promise<void> {
  sessionStore.setState({ activationState: 'not_activated' });
  await activateDevice('sample-code', createStubApiClient());
  await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
}

// Drops all in-memory state, as killing and relaunching the app does (storage is kept).
async function simulateRelaunch(): Promise<void> {
  await databaseModule.resetDatabaseModuleStateForTests();
  resetSessionStoreForTests();
  resetDeviceSessionForTests();
}

async function expectNothingStored(): Promise<void> {
  expect(await loadDeviceCredentials()).toBeNull();
  expect(await hasDatabaseKey()).toBe(false);
  expect(secureStoreMock.listStorageKeys()).toEqual([]);
  expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
}

describe('deviceSession', () => {
  beforeEach(() => {
    mockDeviceState.modelName = 'iPhone 15';
    mockDeviceState.deviceName = "Ryan's iPhone";
    resetSessionStoreForTests();
    resetDeviceSessionForTests();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('initializeDeviceSession', () => {
    it('starts a fresh install as not activated and checks the passcode', async () => {
      await expect(initializeDeviceSession()).resolves.toBe('not_activated');

      expect(getSessionState()).toMatchObject({
        activationState: 'not_activated',
        isPasscodeSet: true,
        isLocked: true,
      });
      expect(hasCompletedFirstRun()).toBe(true);
      await expectNothingStored();
    });

    it('clears stale Keychain items after a reinstall before reading credentials', async () => {
      await seedStoredActivatedDevice();
      // The kv-store is deleted with the app; the Keychain and (here) the file survive.
      keyValueStoreMock.reset();

      await expect(initializeDeviceSession()).resolves.toBe('not_activated');
      await expectNothingStored();
    });

    it('restores an activated device: opens the database and reads the club from the roster', async () => {
      await seedStoredActivatedDevice();

      await expect(initializeDeviceSession()).resolves.toBe('activated');

      expect(getSessionState()).toMatchObject({
        activationState: 'activated',
        scannerUuid: SAMPLE_CREDENTIALS.scannerUuid,
        clubName: 'Club A',
        isOnboardingInProgress: false,
        isLocked: true,
        isPasscodeSet: true,
      });
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).resolves.toMatchObject({
        riderName: 'Rider A',
      });
    });

    it('records a missing device passcode', async () => {
      markFirstRunCompleted();
      localAuthenticationMock.set({ enrolledLevel: localAuthenticationMock.SecurityLevel.NONE });

      await initializeDeviceSession();

      expect(getSessionState().isPasscodeSet).toBe(false);
    });

    it('fails closed to "no passcode" when the passcode check throws', async () => {
      markFirstRunCompleted();
      jest
        .spyOn(LocalAuthentication, 'getEnrolledLevelAsync')
        .mockRejectedValueOnce(new Error('local authentication unavailable'));

      await expect(initializeDeviceSession()).resolves.toBe('not_activated');

      expect(getSessionState().isPasscodeSet).toBe(false);
    });

    it('shares one run between concurrent calls', async () => {
      const firstInitialization = initializeDeviceSession();
      const secondInitialization = initializeDeviceSession();

      expect(secondInitialization).toBe(firstInitialization);
      await expect(firstInitialization).resolves.toBe('not_activated');
    });

    describe('interrupted-wipe recovery', () => {
      it('key and database without a token: deletes both', async () => {
        await seedStoredActivatedDevice();
        // Simulate the wipe dying after deleting the credentials.
        await deleteDeviceCredentials();
        expect(await hasDatabaseKey()).toBe(true);
        expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(true);

        await expect(initializeDeviceSession()).resolves.toBe('not_activated');

        await expectNothingStored();
      });

      it('key without a database file: deletes the key', async () => {
        markFirstRunCompleted();
        await createAndStoreDatabaseKey();

        await expect(initializeDeviceSession()).resolves.toBe('not_activated');

        await expectNothingStored();
      });

      it('key with half a credential pair: deletes the leftover half and the key', async () => {
        markFirstRunCompleted();
        await saveDeviceCredentials(SAMPLE_CREDENTIALS);
        await SecureStore.deleteItemAsync('tmt.authentication_token', {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        await createAndStoreDatabaseKey();
        expect(secureStoreMock.listStorageKeys()).toHaveLength(2);

        await expect(initializeDeviceSession()).resolves.toBe('not_activated');

        await expectNothingStored();
      });

      it('database without a key but with credentials: reopens with a fresh, empty database', async () => {
        await seedStoredActivatedDevice();
        await deleteDatabaseKey();
        expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(true);

        await expect(initializeDeviceSession()).resolves.toBe('activated');

        expect(await hasDatabaseKey()).toBe(true);
        await expect(getRosterMeta()).resolves.toBeNull();
        expect(getSessionState().clubName).toBeUndefined();
      });
    });
  });

  describe('activateDevice', () => {
    beforeEach(() => {
      markFirstRunCompleted();
      sessionStore.setState({ activationState: 'not_activated' });
    });

    it('sends the normalized code, device name and platform, then stores and opens everything', async () => {
      const stubApiClient = createStubApiClient();

      await activateDevice('  abcd-1234 \n', stubApiClient);

      expect(stubApiClient.activateDevice).toHaveBeenCalledTimes(1);
      const [sentRequest] = stubApiClient.activateDevice.mock.calls[0] as [ActivateDeviceRequest];
      expect(sentRequest).toEqual({
        activationCode: 'ABCD-1234',
        deviceName: 'iPhone 15',
        platform: 'ios',
      });
      await expect(getAuthenticationCredentials()).resolves.toEqual(SAMPLE_CREDENTIALS);
      expect(await hasDatabaseKey()).toBe(true);
      await expect(getRosterMeta()).resolves.toBeNull();
      expect(getSessionState()).toMatchObject({
        activationState: 'activated',
        scannerUuid: SAMPLE_CREDENTIALS.scannerUuid,
        isOnboardingInProgress: true,
        isLocked: true,
      });
    });

    it('passes the caller abort signal to the API', async () => {
      const stubApiClient = createStubApiClient();
      const abortController = new AbortController();

      await activateDevice('code', stubApiClient, abortController.signal);

      expect(stubApiClient.activateDevice.mock.calls[0][1]).toBe(abortController.signal);
    });

    it('sends the trimmed model name and never the user-given device name', async () => {
      mockDeviceState.modelName = '  iPhone 15 Pro  ';
      mockDeviceState.deviceName = "Ryan's iPhone";
      const stubApiClient = createStubApiClient();

      await activateDevice('code', stubApiClient);

      const [sentRequest] = stubApiClient.activateDevice.mock.calls[0] as [ActivateDeviceRequest];
      expect(sentRequest.deviceName).toBe('iPhone 15 Pro');
      expect(JSON.stringify(sentRequest)).not.toContain('Ryan');
    });

    it.each([null, '', '   '])(
      'falls back to "%s" → "iPhone" when the model name is unavailable, even if a device name is set',
      async (modelName) => {
        mockDeviceState.modelName = modelName;
        const stubApiClient = createStubApiClient();

        await activateDevice('code', stubApiClient);

        expect(stubApiClient.activateDevice.mock.calls[0][0]).toMatchObject({
          deviceName: FALLBACK_DEVICE_NAME,
        });
        expect(FALLBACK_DEVICE_NAME).toBe('iPhone');
      },
    );

    it('works with the demo FakeApiClient code', async () => {
      await activateDevice(DEMO_ACCEPTED_ACTIVATION_CODE.toLowerCase(), new FakeApiClient());

      expect(getSessionState().activationState).toBe('activated');
      expect(getSessionState().clubName).toBe('Demo Valley Cluster');
    });

    it.each([
      ['rejected', 'NOT-A-REAL-CODE', ActivationCodeRejectedError],
      ['unused demo', 'DEMO-EXPIRED', ActivationCodeRejectedError],
    ])(
      'a %s code propagates and never wipes or writes anything',
      async (_description, code, expectedError) => {
        sessionStore.setState({ activationState: 'revoked' });
        setSetting('soundEnabled', false);
        const wipeSpy = jest.spyOn(databaseModule, 'deleteDatabaseAndKey');
        const wipeListener = jest.fn();
        registerDeviceWipeListener(wipeListener);
        const generationBefore = getCurrentSessionGeneration();

        await expect(activateDevice(code, new FakeApiClient())).rejects.toBeInstanceOf(
          expectedError,
        );

        expect(wipeSpy).not.toHaveBeenCalled();
        expect(wipeListener).not.toHaveBeenCalled();
        expect(getCurrentSessionGeneration()).toBe(generationBefore);
        expect(getSessionState().activationState).toBe('revoked');
        expect(getSettings().soundEnabled).toBe(false);
        expect(hasCompletedFirstRun()).toBe(true);
        await expectNothingStored();
      },
    );

    it('a network failure propagates without writing anything', async () => {
      const stubApiClient = createStubApiClient();
      stubApiClient.activateDevice.mockRejectedValue(new NetworkError('activate', 'timeout'));

      await expect(activateDevice('code', stubApiClient)).rejects.toBeInstanceOf(NetworkError);

      expect(getSessionState().activationState).toBe('not_activated');
      await expectNothingStored();
    });

    it('refuses to activate an activated device and keeps its credentials', async () => {
      await activateWithStubApi();
      const stubApiClient = createStubApiClient();

      await expect(activateDevice('other', stubApiClient)).rejects.toBeInstanceOf(
        DeviceAlreadyActivatedError,
      );

      expect(stubApiClient.activateDevice).not.toHaveBeenCalled();
      await expect(getAuthenticationCredentials()).resolves.toEqual(SAMPLE_CREDENTIALS);
    });

    it('starts a new session generation', async () => {
      const generationBefore = getCurrentSessionGeneration();

      await activateDevice('code', createStubApiClient());

      expect(getCurrentSessionGeneration()).toBe(generationBefore + 1);
    });

    it('deletes credentials, database and key when the database cannot be opened', async () => {
      jest
        .spyOn(databaseModule, 'openEncryptedDatabase')
        .mockRejectedValueOnce(new Error('cipher unavailable'));
      const generationBefore = getCurrentSessionGeneration();

      await expect(activateDevice('code', createStubApiClient())).rejects.toThrow(
        'cipher unavailable',
      );

      expect(getSessionState().activationState).toBe('not_activated');
      expect(getCurrentSessionGeneration()).toBe(generationBefore);
      await expectNothingStored();
      await expect(getAuthenticationCredentials()).rejects.toBeInstanceOf(DeviceNotActivatedError);
    });

    it('refuses to activate before initialization finished', async () => {
      sessionStore.setState({ activationState: 'unknown' });

      await expect(activateDevice('code', createStubApiClient())).rejects.toThrow(
        /initializeDeviceSession/,
      );
    });

    it('rejects an empty code without calling the API', async () => {
      const stubApiClient = createStubApiClient();

      await expect(activateDevice('   ', stubApiClient)).rejects.toThrow(/empty/);
      expect(stubApiClient.activateDevice).not.toHaveBeenCalled();
    });
  });

  describe('getAuthenticationCredentials', () => {
    it('throws DeviceNotActivatedError without stored credentials', async () => {
      await expect(getAuthenticationCredentials()).rejects.toBeInstanceOf(DeviceNotActivatedError);
    });
  });

  describe('wipeDevice', () => {
    beforeEach(() => {
      markFirstRunCompleted();
    });

    it.each([
      ['revoked', 'revoked'],
      ['deactivated', 'not_activated'],
    ] as const)('%s: deletes credentials, database and key → %s', async (reason, finalState) => {
      await activateWithStubApi();
      setSetting('hapticsEnabled', false);
      getSessionState().setLocked(false);
      getSessionState().updateRosterSyncStatus({ lastSyncedAt: SAMPLE_ROSTER_META.syncedAt });
      const generationBefore = getCurrentSessionGeneration();

      await wipeDevice(reason);

      await expectNothingStored();
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).rejects.toBeInstanceOf(
        DatabaseWipedError,
      );
      await expect(getAuthenticationCredentials()).rejects.toBeInstanceOf(DeviceNotActivatedError);
      expect(getCurrentSessionGeneration()).toBe(generationBefore + 1);
      expect(isSessionGenerationCurrent(generationBefore)).toBe(false);
      expect(getSessionState()).toMatchObject({
        activationState: finalState,
        scannerUuid: undefined,
        clubName: undefined,
        isOnboardingInProgress: false,
        isLocked: true,
        rosterSyncStatus: { state: 'idle' },
      });
      // Settings survive a wipe.
      expect(getSettings().hapticsEnabled).toBe(false);
    });

    it('bumps the generation before listeners run and before any storage is deleted', async () => {
      await activateWithStubApi();
      const generationBefore = getCurrentSessionGeneration();
      const observations: { isOldGenerationCurrent: boolean; hadCredentials: boolean }[] = [];
      const syncAbortController = new AbortController();
      registerDeviceWipeListener(() => {
        syncAbortController.abort();
      });
      registerDeviceWipeListener((wipeReason) => {
        expect(wipeReason).toBe('revoked');
        observations.push({
          isOldGenerationCurrent: isSessionGenerationCurrent(generationBefore),
          hadCredentials: secureStoreMock.getStoredItem('tmt.authentication_token') !== undefined,
        });
      });

      await wipeDevice('revoked');

      expect(syncAbortController.signal.aborted).toBe(true);
      expect(observations).toEqual([{ isOldGenerationCurrent: false, hadCredentials: true }]);
    });

    it('closes the database before deleting it; a write racing the wipe never survives it', async () => {
      await activateWithStubApi();

      const wipe = wipeDevice('revoked');
      const writeRacingTheWipe = replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
      await wipe;
      await Promise.allSettled([writeRacingTheWipe]);

      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(0);
      await expectNothingStored();
      await expect(replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META)).rejects.toBeInstanceOf(
        DatabaseWipedError,
      );
    });

    it('joins a wipe already in progress: one generation bump, listeners run once', async () => {
      await activateWithStubApi();
      const wipeListener = jest.fn();
      registerDeviceWipeListener(wipeListener);
      const generationBefore = getCurrentSessionGeneration();

      const firstWipe = wipeDevice('revoked');
      const secondWipe = wipeDevice('deactivated');
      expect(secondWipe).toBe(firstWipe);
      await Promise.all([firstWipe, secondWipe]);

      expect(wipeListener).toHaveBeenCalledTimes(1);
      expect(getCurrentSessionGeneration()).toBe(generationBefore + 1);
      expect(getSessionState().activationState).toBe('revoked');
    });

    it('completes even when a listener throws', async () => {
      await activateWithStubApi();
      registerDeviceWipeListener(() => {
        throw new Error('listener bug');
      });

      await wipeDevice('deactivated');

      await expectNothingStored();
      expect(getSessionState().activationState).toBe('not_activated');
    });

    it('stops notifying an unregistered listener', async () => {
      await activateWithStubApi();
      const wipeListener = jest.fn();
      const unregister = registerDeviceWipeListener(wipeListener);
      unregister();

      await wipeDevice('revoked');

      expect(wipeListener).not.toHaveBeenCalled();
    });

    it('signs the session out in memory even when a storage step fails, and rejects', async () => {
      await activateWithStubApi();
      jest
        .spyOn(databaseModule, 'deleteDatabaseAndKey')
        .mockRejectedValueOnce(new Error('disk failure'));

      await expect(wipeDevice('revoked')).rejects.toThrow('disk failure');

      expect(getSessionState().activationState).toBe('revoked');
      expect(await loadDeviceCredentials()).toBeNull();
    });

    it('still deletes the database and key when deleting the credentials fails, and rejects', async () => {
      await activateWithStubApi();
      secureStoreMock.failNextOperation(new Error('keychain locked'));

      await expect(wipeDevice('revoked')).rejects.toThrow('keychain locked');

      expect(getSessionState().activationState).toBe('revoked');
      expect(await hasDatabaseKey()).toBe(false);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).rejects.toBeInstanceOf(
        DatabaseWipedError,
      );
    });

    it('activation after a wipe whose database step failed never reopens the old data', async () => {
      await activateWithStubApi();
      await insertScanSnapshot({
        id: 'scan-before-wipe',
        qrId: 'sample-qr-id',
        status: 'valid',
        scannedAt: new Date().toISOString(),
      });
      await expect(listToday()).resolves.toHaveLength(1);
      const previousDatabaseKey = await readDatabaseKey();
      jest
        .spyOn(databaseModule, 'deleteDatabaseAndKey')
        .mockRejectedValueOnce(new Error('disk failure'));
      await expect(wipeDevice('revoked')).rejects.toThrow('disk failure');
      expect(await readDatabaseKey()).toBe(previousDatabaseKey);

      await activateDevice('new-code', createStubApiClient());

      await expect(listToday()).resolves.toEqual([]);
      await expect(getRosterMeta()).resolves.toBeNull();
      const newDatabaseKey = await readDatabaseKey();
      expect(newDatabaseKey).not.toBeNull();
      expect(newDatabaseKey).not.toBe(previousDatabaseKey);
    });

    it('leaves a state the next launch finishes when the database step failed', async () => {
      await activateWithStubApi();
      jest
        .spyOn(databaseModule, 'deleteDatabaseAndKey')
        .mockRejectedValueOnce(new Error('disk failure'));
      await expect(wipeDevice('revoked')).rejects.toThrow();
      jest.restoreAllMocks();
      await simulateRelaunch();

      // The revoked notice was persisted before the failing step, so the user still sees it.
      await expect(initializeDeviceSession()).resolves.toBe('revoked');

      await expectNothingStored();
    });

    describe('relaunch after a revocation whose credentials step failed', () => {
      async function revokeWithFailingCredentialsDeletion(): Promise<void> {
        await activateWithStubApi();
        secureStoreMock.failNextOperation(new Error('keychain locked'));
        await expect(wipeDevice('revoked')).rejects.toThrow('keychain locked');
        expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
        await simulateRelaunch();
      }

      it('finishes the wipe and shows revoked, never activated', async () => {
        await revokeWithFailingCredentialsDeletion();
        const openDatabaseSpy = jest.spyOn(databaseModule, 'openEncryptedDatabase');

        await expect(initializeDeviceSession()).resolves.toBe('revoked');

        expect(getSessionState()).toMatchObject({
          activationState: 'revoked',
          scannerUuid: undefined,
          clubName: undefined,
        });
        expect(openDatabaseSpy).not.toHaveBeenCalled();
        await expectNothingStored();
      });

      it('still shows revoked without opening the database when the retry fails too', async () => {
        await revokeWithFailingCredentialsDeletion();
        jest
          .spyOn(secureCredentialsModule, 'deleteDeviceCredentials')
          .mockRejectedValueOnce(new Error('keychain locked'));
        const openDatabaseSpy = jest.spyOn(databaseModule, 'openEncryptedDatabase');

        await expect(initializeDeviceSession()).resolves.toBe('revoked');

        expect(getSessionState().activationState).toBe('revoked');
        expect(openDatabaseSpy).not.toHaveBeenCalled();
        expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
        expect(await hasDatabaseKey()).toBe(false);
        expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      });

      it('credentials without a pending revoked notice restore the device as before', async () => {
        await seedStoredActivatedDevice();
        expect(isRevokedNoticePending()).toBe(false);

        await expect(initializeDeviceSession()).resolves.toBe('activated');

        expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
      });
    });

    describe('revoked notice across relaunches', () => {
      it('a revocation keeps showing revoked after a relaunch, with nothing stored', async () => {
        await activateWithStubApi();
        await wipeDevice('revoked');
        await simulateRelaunch();

        await expect(initializeDeviceSession()).resolves.toBe('revoked');

        expect(getSessionState()).toMatchObject({
          activationState: 'revoked',
          clubName: undefined,
        });
        await expectNothingStored();
      });

      it('a deactivation does not set it: relaunch shows onboarding', async () => {
        await activateWithStubApi();
        await wipeDevice('deactivated');
        await simulateRelaunch();

        await expect(initializeDeviceSession()).resolves.toBe('not_activated');
        expect(isRevokedNoticePending()).toBe(false);
      });

      it('a deactivation clears a stale flag left by an interrupted revocation', async () => {
        await activateWithStubApi();
        setRevokedNoticePending(true);

        await wipeDevice('deactivated');

        expect(isRevokedNoticePending()).toBe(false);
      });

      it('acknowledgeRevokedNotice moves to onboarding now and after a relaunch', async () => {
        await activateWithStubApi();
        await wipeDevice('revoked');

        acknowledgeRevokedNotice();

        expect(getSessionState().activationState).toBe('not_activated');
        await simulateRelaunch();
        await expect(initializeDeviceSession()).resolves.toBe('not_activated');
      });

      it('acknowledgeRevokedNotice does nothing unless the session is revoked', async () => {
        await activateWithStubApi();
        setRevokedNoticePending(true);

        acknowledgeRevokedNotice();

        expect(getSessionState().activationState).toBe('activated');
        expect(isRevokedNoticePending()).toBe(true);
      });

      it('a successful activation from the revoked screen clears it', async () => {
        await activateWithStubApi();
        await wipeDevice('revoked');

        await activateDevice('new-code', createStubApiClient());

        expect(isRevokedNoticePending()).toBe(false);
        await simulateRelaunch();
        await expect(initializeDeviceSession()).resolves.toBe('activated');
      });

      it('a rejected activation from the revoked screen keeps it', async () => {
        await activateWithStubApi();
        await wipeDevice('revoked');

        await expect(activateDevice('NOT-A-REAL-CODE', new FakeApiClient())).rejects.toBeInstanceOf(
          ActivationCodeRejectedError,
        );

        expect(isRevokedNoticePending()).toBe(true);
      });
    });

    it('allows activating again after a wipe, on a fresh database', async () => {
      await activateWithStubApi();
      await wipeDevice('revoked');

      await activateDevice('new-code', createStubApiClient());

      expect(getSessionState().activationState).toBe('activated');
      await expect(getRosterMeta()).resolves.toBeNull();
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).resolves.toBeNull();
    });
  });
});
