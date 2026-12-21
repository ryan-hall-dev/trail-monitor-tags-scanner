import type { NetworkState } from 'expo-network';

import type { ApiClient, ApiCredentials, RosterDownload } from '../../../src/api/ApiClient';
import {
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagNotFoundError,
} from '../../../src/api/errors';
import type { RosterEntry } from '../../../src/domain/types';
import * as deviceSessionModule from '../../../src/session/deviceSession';
import {
  activateDevice,
  getCurrentSessionGeneration,
  resetDeviceSessionForTests,
  wipeDevice,
} from '../../../src/session/deviceSession';
import {
  createRosterSyncController,
  type NetworkStateSource,
  type RosterSyncControllerOptions,
} from '../../../src/session/rosterSync';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import {
  DATABASE_FILE_NAME,
  DatabaseWipedError,
  openEncryptedDatabase,
} from '../../../src/storage/database';
import { findByHash, getRosterMeta, replaceRoster } from '../../../src/storage/rosterRepository';
import {
  hasDatabaseKey,
  loadDeviceCredentials,
  saveDeviceCredentials,
} from '../../../src/storage/secureCredentials';
import { markFirstRunCompleted } from '../../../src/storage/settingsStorage';
import { sqliteAdapter } from '../../../test-support/sqliteBetterSqlite3Adapter';

type TimeoutHandle = ReturnType<typeof setTimeout>;

const FIXED_NOW = new Date('2026-12-15T10:00:00.000Z');
const SAMPLE_CREDENTIALS = {
  scannerUuid: '00000000-0000-4000-8000-000000000001',
  authenticationToken: 'sample-device-credential',
};
const SAMPLE_ROSTER_ENTRY: RosterEntry = {
  qrIdHash: 'a'.repeat(64),
  riderName: 'Rider A',
  clubName: 'Club A',
  tagStatus: 'valid',
};
const SAMPLE_ROSTER_DOWNLOAD: RosterDownload = {
  validUntil: '2026-12-20T00:00:00.000Z',
  clubName: 'Club A',
  entries: [SAMPLE_ROSTER_ENTRY],
};
const OLD_ROSTER_ENTRY: RosterEntry = { ...SAMPLE_ROSTER_ENTRY, qrIdHash: 'b'.repeat(64) };
const ONLINE: NetworkState = { isConnected: true, isInternetReachable: true };
const OFFLINE: NetworkState = { isConnected: false, isInternetReachable: false };

interface Deferred<Value> {
  promise: Promise<Value>;
  resolve(value: Value): void;
  reject(reason: unknown): void;
}

function createDeferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

type DownloadRosterMock = jest.Mock<Promise<RosterDownload>, [ApiCredentials, AbortSignal?]>;

function createRosterApiClient(): { apiClient: ApiClient; downloadRoster: DownloadRosterMock } {
  const downloadRoster: DownloadRosterMock = jest.fn(
    async (_credentials: ApiCredentials, _signal?: AbortSignal) => SAMPLE_ROSTER_DOWNLOAD,
  );
  const apiClient: ApiClient = {
    activateDevice: jest.fn(async () => {
      throw new Error('not used');
    }),
    lookupTag: jest.fn(async () => {
      throw new Error('not used');
    }),
    downloadRoster,
    reportTag: jest.fn(async () => {
      throw new Error('not used');
    }),
  };
  return { apiClient, downloadRoster };
}

// Behaves like HttpApiClient: an abort rejects with RequestCancelledError.
function downloadThatWaitsFor(deferredDownload: Deferred<RosterDownload>) {
  return (_credentials: ApiCredentials, signal?: AbortSignal) =>
    new Promise<RosterDownload>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new RequestCancelledError('roster')));
      deferredDownload.promise.then(resolve, reject);
    });
}

// Timers that only run when the test fires them; records every requested delay.
function createManualScheduler() {
  let nextHandle = 1;
  const pendingTimers = new Map<number, { callback: () => void; delayMilliseconds: number }>();
  const requestedDelays: number[] = [];
  return {
    requestedDelays,
    scheduleTimeout: (callback: () => void, delayMilliseconds: number): TimeoutHandle => {
      const handle = nextHandle;
      nextHandle += 1;
      requestedDelays.push(delayMilliseconds);
      pendingTimers.set(handle, { callback, delayMilliseconds });
      return handle as unknown as TimeoutHandle;
    },
    cancelTimeout: (handle: TimeoutHandle) => {
      pendingTimers.delete(handle as unknown as number);
    },
    pendingDelays: () => [...pendingTimers.values()].map((timer) => timer.delayMilliseconds),
    fireAll: () => {
      const timersToFire = [...pendingTimers.entries()];
      pendingTimers.clear();
      for (const [, timer] of timersToFire) timer.callback();
    },
  };
}

// Backoff waits resolve on the next macrotask (no real delay) and are recorded. Long timers (the
// periodic sync) are held and never fire, so tests that start() the controller do not loop.
const LONGEST_IMMEDIATE_DELAY_MILLISECONDS = 60_000;
function createImmediateScheduler() {
  const requestedDelays: number[] = [];
  return {
    requestedDelays,
    scheduleTimeout: (callback: () => void, delayMilliseconds: number): TimeoutHandle => {
      if (delayMilliseconds > LONGEST_IMMEDIATE_DELAY_MILLISECONDS) {
        return setTimeout(() => undefined, 0);
      }
      requestedDelays.push(delayMilliseconds);
      return setTimeout(callback, 0);
    },
    cancelTimeout: (handle: TimeoutHandle) => clearTimeout(handle),
  };
}

function createFakeNetworkStateSource(initialNetworkState: NetworkState) {
  let currentListener: ((networkState: NetworkState) => void) | undefined;
  const removeSubscription = jest.fn(() => {
    currentListener = undefined;
  });
  const networkStateSource: NetworkStateSource = {
    getNetworkStateAsync: jest.fn(async () => initialNetworkState),
    addNetworkStateListener: jest.fn((listener) => {
      currentListener = listener;
      return { remove: removeSubscription };
    }),
  };
  return {
    networkStateSource,
    removeSubscription,
    emit: (networkState: NetworkState) => currentListener?.(networkState),
  };
}

function createController(overrides: Partial<RosterSyncControllerOptions> = {}) {
  const { apiClient, downloadRoster } = createRosterApiClient();
  const immediateScheduler = createImmediateScheduler();
  const fakeNetwork = createFakeNetworkStateSource(ONLINE);
  const controller = createRosterSyncController({
    apiClient,
    now: () => FIXED_NOW,
    scheduleTimeout: immediateScheduler.scheduleTimeout,
    cancelTimeout: immediateScheduler.cancelTimeout,
    networkStateSource: fakeNetwork.networkStateSource,
    ...overrides,
  });
  return { controller, downloadRoster, immediateScheduler, fakeNetwork };
}

async function seedActivatedDevice(): Promise<void> {
  markFirstRunCompleted();
  await saveDeviceCredentials(SAMPLE_CREDENTIALS);
  await openEncryptedDatabase();
  sessionStore.setState({ activationState: 'activated' });
}

async function flushAsyncWork(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe('rosterSync', () => {
  beforeEach(async () => {
    resetSessionStoreForTests();
    resetDeviceSessionForTests();
    await seedActivatedDevice();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('a successful sync', () => {
    it('stores the roster with its meta and updates the club and status', async () => {
      const { controller, downloadRoster } = createController();

      await expect(controller.syncNow('manual')).resolves.toBe('synced');

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(downloadRoster.mock.calls[0][0]).toMatchObject({
        authenticationToken: SAMPLE_CREDENTIALS.authenticationToken,
      });
      expect(downloadRoster.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).resolves.toMatchObject({
        riderName: 'Rider A',
      });
      await expect(getRosterMeta()).resolves.toEqual({
        validUntil: SAMPLE_ROSTER_DOWNLOAD.validUntil,
        syncedAt: FIXED_NOW.toISOString(),
        clubName: 'Club A',
      });
      expect(getSessionState().clubName).toBe('Club A');
      expect(getSessionState().rosterSyncStatus).toEqual({
        state: 'idle',
        lastSyncedAt: FIXED_NOW.toISOString(),
        rosterValidUntil: SAMPLE_ROSTER_DOWNLOAD.validUntil,
        lastErrorKind: undefined,
      });
    });

    it('stores an empty roster with the club name from meta, also for the next launch', async () => {
      const { controller, downloadRoster } = createController();
      downloadRoster.mockResolvedValue({
        validUntil: '2026-12-20T00:00:00.000Z',
        clubName: 'Club A',
        entries: [],
      });

      await expect(controller.syncNow('manual')).resolves.toBe('synced');

      expect(getSessionState().clubName).toBe('Club A');
      // A relaunch reads the club name from the roster meta.
      resetSessionStoreForTests();
      await expect(getRosterMeta()).resolves.toMatchObject({ clubName: 'Club A' });
    });

    it('clears a previous error once a sync succeeds', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      downloadRoster.mockRejectedValueOnce(new NetworkError('roster', 'timeout'));
      await controller.syncNow('manual');
      expect(getSessionState().rosterSyncStatus.state).toBe('error');

      await controller.syncNow('manual');

      expect(getSessionState().rosterSyncStatus).toMatchObject({
        state: 'idle',
        lastErrorKind: undefined,
      });
    });

    it('keeps lastErrorKind while the next run is syncing, so the header failed state holds until a success', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      downloadRoster.mockRejectedValueOnce(new NetworkError('roster', 'timeout'));
      await controller.syncNow('manual');
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(downloadThatWaitsFor(deferredDownload));

      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();
      expect(getSessionState().rosterSyncStatus).toMatchObject({
        state: 'syncing',
        lastErrorKind: 'NetworkError',
      });

      deferredDownload.resolve(SAMPLE_ROSTER_DOWNLOAD);
      await runningSync;
      expect(getSessionState().rosterSyncStatus.lastErrorKind).toBeUndefined();
    });
  });

  describe('single flight', () => {
    it('concurrent triggers share one run and cause one download', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(downloadThatWaitsFor(deferredDownload));

      const manualSync = controller.syncNow('manual');
      const foregroundSync = controller.syncNow('foreground');
      const periodicSync = controller.syncNow('periodic');
      expect(foregroundSync).toBe(manualSync);
      expect(periodicSync).toBe(manualSync);
      await flushAsyncWork();
      expect(getSessionState().rosterSyncStatus.state).toBe('syncing');
      deferredDownload.resolve(SAMPLE_ROSTER_DOWNLOAD);

      await expect(Promise.all([manualSync, foregroundSync, periodicSync])).resolves.toEqual([
        'synced',
        'synced',
        'synced',
      ]);
      expect(downloadRoster).toHaveBeenCalledTimes(1);
    });

    it('a trigger after the run finished starts a new download', async () => {
      const { controller, downloadRoster } = createController();

      await controller.syncNow('manual');
      await controller.syncNow('manual');

      expect(downloadRoster).toHaveBeenCalledTimes(2);
    });
  });

  describe('wipe and session generation', () => {
    it('a wipe during the download aborts it, writes nothing and leaves the device wiped', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(downloadThatWaitsFor(deferredDownload));
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();
      expect(downloadRoster).toHaveBeenCalledTimes(1);

      await wipeDevice('revoked');

      await expect(runningSync).resolves.toBe('discarded_stale_session');
      expect(downloadRoster.mock.calls[0][1]?.aborted).toBe(true);
      // Not retried: the cancellation is final.
      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(await loadDeviceCredentials()).toBeNull();
      expect(await hasDatabaseKey()).toBe(false);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseWipedError);
      // The wipe reset the store; the discarded run did not touch it afterwards.
      expect(getSessionState()).toMatchObject({
        activationState: 'revoked',
        clubName: undefined,
        rosterSyncStatus: { state: 'idle' },
      });
    });

    it('a download that ignores the abort and succeeds after a wipe writes nothing', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(() => deferredDownload.promise);
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();

      await wipeDevice('deactivated');
      deferredDownload.resolve(SAMPLE_ROSTER_DOWNLOAD);

      await expect(runningSync).resolves.toBe('discarded_stale_session');
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(getSessionState().clubName).toBeUndefined();
      expect(getSessionState().rosterSyncStatus).toEqual({ state: 'idle' });
    });

    it('discards a result whose session generation is stale, even on an open database', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(() => deferredDownload.promise);
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();

      // As after a wipe followed by a new activation: the database is open again.
      sessionStore.setState((state) => ({ sessionGeneration: state.sessionGeneration + 1 }));
      deferredDownload.resolve(SAMPLE_ROSTER_DOWNLOAD);

      await expect(runningSync).resolves.toBe('discarded_stale_session');
      await expect(getRosterMeta()).resolves.toBeNull();
      expect(getSessionState().clubName).toBeUndefined();
    });

    it('a revocation reported to a stale run never wipes the newer session', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      // Ignores the abort, like a response already on its way.
      downloadRoster.mockImplementation(() => deferredDownload.promise);
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();
      await wipeDevice('revoked');
      await activateDevice('new-code', {
        activateDevice: jest.fn(async () => ({ ...SAMPLE_CREDENTIALS })),
        lookupTag: jest.fn(),
        downloadRoster: jest.fn(),
        reportTag: jest.fn(),
      });

      deferredDownload.reject(new DeviceRevokedError('roster', 401));

      await expect(runningSync).resolves.toBe('discarded_stale_session');
      expect(getSessionState().activationState).toBe('activated');
      await expect(loadDeviceCredentials()).resolves.toEqual(SAMPLE_CREDENTIALS);
      expect(await hasDatabaseKey()).toBe(true);
    });

    it('a run that read the credentials while an activation finished is discarded', async () => {
      const { controller, downloadRoster } = createController();
      sessionStore.setState({ activationState: 'not_activated' });
      const realGetAuthenticationCredentials = deviceSessionModule.getAuthenticationCredentials;
      jest
        .spyOn(deviceSessionModule, 'getAuthenticationCredentials')
        .mockImplementationOnce(async () => {
          const credentials = await realGetAuthenticationCredentials();
          // activateDevice finishes during the read: activated, under a new generation.
          sessionStore.setState((state) => ({
            activationState: 'activated',
            sessionGeneration: state.sessionGeneration + 1,
          }));
          return credentials;
        });
      const generationBefore = getCurrentSessionGeneration();

      await expect(controller.syncNow('manual')).resolves.toBe('discarded_stale_session');

      expect(getCurrentSessionGeneration()).toBe(generationBefore + 1);
      expect(downloadRoster).not.toHaveBeenCalled();
      expect(getSessionState().rosterSyncStatus).toEqual({ state: 'idle' });
    });

    it('unregisters its wipe listener when the run ends', async () => {
      const { controller, downloadRoster } = createController();
      await controller.syncNow('manual');
      const finishedRunSignal = downloadRoster.mock.calls[0][1];

      await wipeDevice('deactivated');

      expect(finishedRunSignal?.aborted).toBe(false);
    });
  });

  describe('retries', () => {
    it('retries a NetworkError twice with backoff, then reports the error', async () => {
      const { controller, downloadRoster, immediateScheduler } = createController();
      downloadRoster.mockImplementation(async () => {
        throw new NetworkError('roster', 'timeout');
      });

      await expect(controller.syncNow('manual')).resolves.toBe('failed');

      expect(downloadRoster).toHaveBeenCalledTimes(3);
      expect(immediateScheduler.requestedDelays).toEqual([1000, 3000]);
      expect(getSessionState().rosterSyncStatus).toMatchObject({
        state: 'error',
        lastErrorKind: 'NetworkError',
      });
    });

    it('never retries a ContractError: the same response would fail again', async () => {
      const { controller, downloadRoster, immediateScheduler } = createController();
      downloadRoster.mockRejectedValue(new ContractError('roster', 'schema_mismatch'));

      await expect(controller.syncNow('manual')).resolves.toBe('failed');

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(immediateScheduler.requestedDelays).toEqual([]);
      expect(getSessionState().rosterSyncStatus).toMatchObject({
        state: 'error',
        lastErrorKind: 'ContractError',
      });
    });

    it('succeeds when a retry succeeds', async () => {
      const { controller, downloadRoster } = createController();
      downloadRoster
        .mockRejectedValueOnce(new NetworkError('roster', 'connection_failed'))
        .mockRejectedValueOnce(new NetworkError('roster', 'server_error', { httpStatus: 503 }));

      await expect(controller.syncNow('manual')).resolves.toBe('synced');

      expect(downloadRoster).toHaveBeenCalledTimes(3);
      await expect(getRosterMeta()).resolves.not.toBeNull();
    });

    it.each([401, 403])(
      'never retries a revoked device (%i) and wipes it as revoked',
      async (httpStatus) => {
        const { controller, downloadRoster, immediateScheduler } = createController();
        await replaceRoster([OLD_ROSTER_ENTRY], {
          validUntil: '2026-12-20T00:00:00.000Z',
          syncedAt: '2026-12-14T10:00:00.000Z',
        });
        downloadRoster.mockRejectedValue(new DeviceRevokedError('roster', httpStatus));

        await expect(controller.syncNow('manual')).resolves.toBe('device_revoked');

        expect(downloadRoster).toHaveBeenCalledTimes(1);
        expect(immediateScheduler.requestedDelays).toEqual([]);
        expect(getSessionState().activationState).toBe('revoked');
        expect(await loadDeviceCredentials()).toBeNull();
        expect(await hasDatabaseKey()).toBe(false);
        expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      },
    );

    it('never retries a cluster with no active clubs, keeps the device and the stored roster, and reports it', async () => {
      const { controller, downloadRoster, immediateScheduler } = createController();
      await replaceRoster([OLD_ROSTER_ENTRY], {
        validUntil: '2026-12-20T00:00:00.000Z',
        syncedAt: '2026-12-14T10:00:00.000Z',
      });
      downloadRoster.mockRejectedValue(new ClubInactiveError('roster', 403));

      await expect(controller.syncNow('manual')).resolves.toBe('failed');

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(immediateScheduler.requestedDelays).toEqual([]);
      expect(getSessionState().activationState).toBe('activated');
      expect(getSessionState().rosterSyncStatus).toMatchObject({
        state: 'error',
        lastErrorKind: 'ClubInactiveError',
      });
      expect(await loadDeviceCredentials()).not.toBeNull();
      await expect(getRosterMeta()).resolves.not.toBeNull();
    });

    it('never retries a cancellation (stop) and returns to idle', async () => {
      const { controller, downloadRoster } = createController();
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(downloadThatWaitsFor(deferredDownload));
      controller.start();
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();

      controller.stop();

      await expect(runningSync).resolves.toBe('cancelled');
      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(getSessionState().rosterSyncStatus.state).toBe('idle');
      await expect(getRosterMeta()).resolves.toBeNull();
    });

    it('stop during a backoff wait cancels the retry', async () => {
      const manualScheduler = createManualScheduler();
      const { controller, downloadRoster } = createController({
        scheduleTimeout: manualScheduler.scheduleTimeout,
        cancelTimeout: manualScheduler.cancelTimeout,
      });
      downloadRoster.mockRejectedValue(new NetworkError('roster', 'timeout'));
      controller.start();
      const runningSync = controller.syncNow('manual');
      await flushAsyncWork();
      expect(manualScheduler.pendingDelays()).toContain(1000);

      controller.stop();

      await expect(runningSync).resolves.toBe('cancelled');
      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(manualScheduler.pendingDelays()).toEqual([]);
    });

    it('does not retry other errors', async () => {
      const { controller, downloadRoster } = createController();
      downloadRoster.mockRejectedValue(new TagNotFoundError(404));

      await expect(controller.syncNow('manual')).resolves.toBe('failed');

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(getSessionState().rosterSyncStatus.lastErrorKind).toBe('TagNotFoundError');
    });

    it('reports only the error name, never its message', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      downloadRoster.mockRejectedValue(new Error('Rider A +15550000001'));

      await controller.syncNow('manual');

      expect(getSessionState().rosterSyncStatus.lastErrorKind).toBe('Error');
    });
  });

  describe('not activated', () => {
    it('skips quietly without credentials', async () => {
      const { controller, downloadRoster } = createController();
      await wipeDevice('deactivated');

      await expect(controller.syncNow('manual')).resolves.toBe('skipped_not_activated');

      expect(downloadRoster).not.toHaveBeenCalled();
      expect(getSessionState().rosterSyncStatus).toEqual({ state: 'idle' });
    });

    it('skips credentials saved by an activation that has not finished yet', async () => {
      const { controller, downloadRoster } = createController();
      sessionStore.setState({ activationState: 'not_activated' });

      await expect(controller.syncNow('manual')).resolves.toBe('skipped_not_activated');

      expect(downloadRoster).not.toHaveBeenCalled();
      expect(getSessionState().rosterSyncStatus).toEqual({ state: 'idle' });
    });
  });

  describe('expiry purge', () => {
    async function seedRoster(validUntil: string): Promise<void> {
      await replaceRoster([OLD_ROSTER_ENTRY], {
        validUntil,
        syncedAt: '2026-12-14T10:00:00.000Z',
        clubName: 'Club A',
      });
    }

    it('purges an expired roster when a sync fails', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      await seedRoster(FIXED_NOW.toISOString());
      downloadRoster.mockRejectedValue(new NetworkError('roster', 'connection_failed'));

      await expect(controller.syncNow('manual')).resolves.toBe('failed');

      await expect(getRosterMeta()).resolves.toBeNull();
      await expect(findByHash(OLD_ROSTER_ENTRY.qrIdHash)).resolves.toBeNull();
      expect(getSessionState().rosterSyncStatus.rosterValidUntil).toBeUndefined();
    });

    it('purges an expired roster restored from a past sync: no rosterValidUntil for the header (regression)', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      await seedRoster('2026-12-15T09:00:00.000Z');
      getSessionState().updateRosterSyncStatus({
        lastSyncedAt: '2026-12-14T10:00:00.000Z',
        rosterValidUntil: '2026-12-15T09:00:00.000Z',
      });
      downloadRoster.mockRejectedValue(new NetworkError('roster', 'connection_failed'));

      await controller.syncNow('launch');

      // lastSyncedAt stays (Settings shows it as history); the header must key off
      // rosterValidUntil and lastErrorKind, which say "no roster" and "last sync failed".
      expect(getSessionState().rosterSyncStatus).toEqual({
        state: 'error',
        lastSyncedAt: '2026-12-14T10:00:00.000Z',
        rosterValidUntil: undefined,
        lastErrorKind: 'NetworkError',
      });
    });

    it('purges an expired roster at the start of a run, before the download returns', async () => {
      const { controller, downloadRoster } = createController();
      await seedRoster('2026-12-15T09:59:59.000Z');
      const deferredDownload = createDeferred<RosterDownload>();
      downloadRoster.mockImplementation(downloadThatWaitsFor(deferredDownload));

      const runningSync = controller.syncNow('launch');
      await flushAsyncWork();

      await expect(getRosterMeta()).resolves.toBeNull();
      deferredDownload.resolve(SAMPLE_ROSTER_DOWNLOAD);
      await expect(runningSync).resolves.toBe('synced');
      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).resolves.not.toBeNull();
    });

    it('purges an unparsable expiry (fails safe)', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      await seedRoster('not-a-date');
      downloadRoster.mockRejectedValue(new NetworkError('roster', 'timeout'));

      await controller.syncNow('manual');

      await expect(getRosterMeta()).resolves.toBeNull();
    });

    it('keeps a valid roster on failure and restores its status after a relaunch', async () => {
      const { controller, downloadRoster } = createController({ retryCount: 0 });
      await seedRoster('2026-12-15T10:00:01.000Z');
      downloadRoster.mockRejectedValue(new NetworkError('roster', 'timeout'));

      await controller.syncNow('launch');

      await expect(findByHash(OLD_ROSTER_ENTRY.qrIdHash)).resolves.not.toBeNull();
      expect(getSessionState().rosterSyncStatus).toEqual({
        state: 'error',
        lastErrorKind: 'NetworkError',
        lastSyncedAt: '2026-12-14T10:00:00.000Z',
        rosterValidUntil: '2026-12-15T10:00:01.000Z',
      });
    });
  });

  describe('triggers', () => {
    it('start syncs once (launch) and throws if started twice', async () => {
      const { controller, downloadRoster } = createController();

      controller.start();
      await controller.syncNow('manual');

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(() => controller.start()).toThrow(/already started/);
      controller.stop();
    });

    it('keeps isOnline in the store from the initial state and later changes', async () => {
      const { controller, fakeNetwork } = createController();
      expect(getSessionState().isOnline).toBe('unknown');

      controller.start();
      await controller.syncNow('manual');
      await flushAsyncWork();
      expect(getSessionState().isOnline).toBe(true);

      fakeNetwork.emit(OFFLINE);
      expect(getSessionState().isOnline).toBe(false);
      fakeNetwork.emit({ isConnected: true, isInternetReachable: undefined });
      expect(getSessionState().isOnline).toBe(true);
      fakeNetwork.emit({ isConnected: true, isInternetReachable: false });
      expect(getSessionState().isOnline).toBe(false);
      controller.stop();
      expect(fakeNetwork.removeSubscription).toHaveBeenCalledTimes(1);
    });

    it('keeps isOnline unknown when the initial network state cannot be read (no false Offline)', async () => {
      const { controller, fakeNetwork } = createController();
      jest
        .mocked(fakeNetwork.networkStateSource.getNetworkStateAsync)
        .mockRejectedValue(new Error('network state unavailable'));

      controller.start();
      await controller.syncNow('manual');
      await flushAsyncWork();
      expect(getSessionState().isOnline).toBe('unknown');

      fakeNetwork.emit(OFFLINE);
      expect(getSessionState().isOnline).toBe(false);
      controller.stop();
    });

    it('syncs when the network comes back (offline → online), not on online → online', async () => {
      const { controller, downloadRoster, fakeNetwork } = createController();
      controller.start();
      await controller.syncNow('manual');
      await flushAsyncWork();

      fakeNetwork.emit(ONLINE);
      await controller.syncNow('manual');
      expect(downloadRoster).toHaveBeenCalledTimes(2);

      fakeNetwork.emit(OFFLINE);
      fakeNetwork.emit(ONLINE);
      await flushAsyncWork();
      expect(downloadRoster).toHaveBeenCalledTimes(3);
      controller.stop();
    });

    it('does not sync on network regain while in the background', async () => {
      const { controller, downloadRoster, fakeNetwork } = createController();
      controller.start();
      await controller.syncNow('manual');
      controller.notifyAppBackgrounded();

      fakeNetwork.emit(OFFLINE);
      fakeNetwork.emit(ONLINE);
      await flushAsyncWork();

      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(getSessionState().isOnline).toBe(true);
      controller.stop();
    });

    it('syncs every 15 min only while in the foreground', async () => {
      const manualScheduler = createManualScheduler();
      const { controller, downloadRoster } = createController({
        scheduleTimeout: manualScheduler.scheduleTimeout,
        cancelTimeout: manualScheduler.cancelTimeout,
      });
      controller.start();
      await controller.syncNow('manual');
      expect(downloadRoster).toHaveBeenCalledTimes(1);
      expect(manualScheduler.pendingDelays()).toEqual([15 * 60_000]);

      manualScheduler.fireAll();
      await controller.syncNow('manual');
      expect(downloadRoster).toHaveBeenCalledTimes(2);
      expect(manualScheduler.pendingDelays()).toEqual([15 * 60_000]);

      controller.notifyAppBackgrounded();
      expect(manualScheduler.pendingDelays()).toEqual([]);
      manualScheduler.fireAll();
      await flushAsyncWork();
      expect(downloadRoster).toHaveBeenCalledTimes(2);

      controller.notifyAppForegrounded();
      await controller.syncNow('manual');
      expect(downloadRoster).toHaveBeenCalledTimes(3);
      expect(manualScheduler.pendingDelays()).toEqual([15 * 60_000]);

      controller.stop();
      expect(manualScheduler.pendingDelays()).toEqual([]);
    });

    it('ignores foreground notifications before start', async () => {
      const { controller, downloadRoster } = createController();

      controller.notifyAppForegrounded();
      await flushAsyncWork();

      expect(downloadRoster).not.toHaveBeenCalled();
    });
  });
});
