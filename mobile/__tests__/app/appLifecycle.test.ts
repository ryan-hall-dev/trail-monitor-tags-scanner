import type { AppStateStatus } from 'react-native';

import { startAppLifecycle, type AppStartupStatus } from '../../src/app-shell/appLifecycle';
import { logger } from '../../src/logging/logger';
import { startAppLock, stopAppLock } from '../../src/session/appLock';
import { initializeDeviceSession } from '../../src/session/deviceSession';
import type { AppStateSource } from '../../src/session/lockController';
import type { MidnightReset } from '../../src/session/midnightReset';
import { refreshDevicePasscodeStatus } from '../../src/session/reauth';
import type { RosterSyncController, SyncOutcome, SyncTrigger } from '../../src/session/rosterSync';
import { getSessionState, resetSessionStoreForTests } from '../../src/session/sessionStore';

jest.mock('../../src/session/appLock', () => ({
  startAppLock: jest.fn(),
  stopAppLock: jest.fn(),
}));
jest.mock('../../src/session/deviceSession', () => ({ initializeDeviceSession: jest.fn() }));
jest.mock('../../src/session/reauth', () => ({ refreshDevicePasscodeStatus: jest.fn() }));

const startAppLockMock = jest.mocked(startAppLock);
const stopAppLockMock = jest.mocked(stopAppLock);
const initializeDeviceSessionMock = jest.mocked(initializeDeviceSession);
const refreshDevicePasscodeStatusMock = jest.mocked(refreshDevicePasscodeStatus);

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

// Supports several listeners, like React Native's AppState.
function createFakeAppStateSource() {
  const changeListeners = new Set<(nextAppState: AppStateStatus) => void>();
  const fakeAppStateSource: AppStateSource = {
    getCurrentState: () => 'active',
    addChangeListener: (listener) => {
      changeListeners.add(listener);
      return { remove: () => changeListeners.delete(listener) };
    },
  };
  const emitAppStateChange = (nextAppState: AppStateStatus) => {
    for (const listener of [...changeListeners]) listener(nextAppState);
  };
  return { fakeAppStateSource, emitAppStateChange, changeListeners };
}

function createFakeServices(callOrder: string[]) {
  const rosterSync: jest.Mocked<RosterSyncController> = {
    start: jest.fn(() => void callOrder.push('rosterSync.start')),
    stop: jest.fn(),
    syncNow: jest.fn((_trigger: SyncTrigger) => Promise.resolve<SyncOutcome>('synced')),
    notifyAppForegrounded: jest.fn(),
    notifyAppBackgrounded: jest.fn(),
  };
  const midnightReset: jest.Mocked<MidnightReset> = {
    start: jest.fn(() => void callOrder.push('midnightReset.start')),
    stop: jest.fn(),
    runNow: jest.fn(() => Promise.resolve()),
  };
  return { rosterSync, midnightReset };
}

// Lets awaited promise chains inside the lifecycle settle.
const flushPromises = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('startAppLifecycle', () => {
  let callOrder: string[];
  let services: ReturnType<typeof createFakeServices>;
  let appState: ReturnType<typeof createFakeAppStateSource>;
  let startupStatuses: AppStartupStatus[];

  function startLifecycle() {
    return startAppLifecycle({
      ...services,
      appStateSource: appState.fakeAppStateSource,
      onStartupStatusChange: (startupStatus) => startupStatuses.push(startupStatus),
    });
  }

  function getOnReturnedFromBackground() {
    const onReturnedFromBackground = startAppLockMock.mock.calls[0]?.[0]?.onReturnedFromBackground;
    if (onReturnedFromBackground === undefined) throw new Error('No onReturnedFromBackground.');
    return onReturnedFromBackground;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    resetSessionStoreForTests();
    callOrder = [];
    services = createFakeServices(callOrder);
    appState = createFakeAppStateSource();
    startupStatuses = [];
    startAppLockMock.mockImplementation(() => void callOrder.push('startAppLock'));
    initializeDeviceSessionMock.mockImplementation(async () => {
      callOrder.push('initializeDeviceSession');
      return 'not_activated';
    });
    refreshDevicePasscodeStatusMock.mockResolvedValue(true);
  });

  it('starts the lock, then initialises the session, then starts sync and midnight reset', async () => {
    startLifecycle();
    await flushPromises();

    expect(callOrder).toEqual([
      'startAppLock',
      'initializeDeviceSession',
      'rosterSync.start',
      'midnightReset.start',
    ]);
    expect(startAppLockMock).toHaveBeenCalledWith(
      expect.objectContaining({ appStateSource: appState.fakeAppStateSource }),
    );
    expect(startupStatuses).toEqual(['starting', 'ready']);
  });

  it('does not start sync or midnight reset before the session is initialised', async () => {
    const initialization = createDeferred<'activated'>();
    initializeDeviceSessionMock.mockReturnValue(initialization.promise);
    startLifecycle();
    await flushPromises();
    expect(services.rosterSync.start).not.toHaveBeenCalled();
    expect(services.midnightReset.start).not.toHaveBeenCalled();
    expect(startupStatuses).toEqual(['starting']);

    initialization.resolve('activated');
    await flushPromises();
    expect(services.rosterSync.start).toHaveBeenCalledTimes(1);
    expect(services.midnightReset.start).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the session cannot start: logs the error, starts nothing, can retry', async () => {
    const loggerErrorSpy = jest.spyOn(logger, 'error');
    initializeDeviceSessionMock.mockRejectedValueOnce(new Error('Keychain not available'));
    const appLifecycle = startLifecycle();
    await flushPromises();

    expect(startupStatuses).toEqual(['starting', 'failed']);
    expect(loggerErrorSpy).toHaveBeenCalledWith('app_shell.startup_failed', {
      error: expect.any(Error),
    });
    expect(services.rosterSync.start).not.toHaveBeenCalled();
    expect(services.midnightReset.start).not.toHaveBeenCalled();
    expect(getSessionState().activationState).toBe('unknown');
    expect(getSessionState().isLocked).toBe(true);

    appLifecycle.retryStartup();
    await flushPromises();
    expect(startupStatuses).toEqual(['starting', 'failed', 'starting', 'ready']);
    expect(services.rosterSync.start).toHaveBeenCalledTimes(1);
  });

  it('ignores a retry unless the startup failed', async () => {
    const appLifecycle = startLifecycle();
    await flushPromises();
    appLifecycle.retryStartup();
    await flushPromises();
    expect(initializeDeviceSessionMock).toHaveBeenCalledTimes(1);
  });

  it('on a return from background re-checks the passcode, syncs and runs the midnight reset', async () => {
    startLifecycle();
    await flushPromises();

    getOnReturnedFromBackground()(6 * 60_000);
    await flushPromises();

    expect(refreshDevicePasscodeStatusMock).toHaveBeenCalledTimes(1);
    expect(services.rosterSync.notifyAppForegrounded).toHaveBeenCalledTimes(1);
    expect(services.midnightReset.runNow).toHaveBeenCalledTimes(1);
  });

  it('treats a failed passcode re-check as no passcode (fail closed)', async () => {
    refreshDevicePasscodeStatusMock.mockRejectedValueOnce(new Error('native failure'));
    getSessionState().setPasscodeSet(true);
    startLifecycle();
    await flushPromises();

    getOnReturnedFromBackground()(1000);
    await flushPromises();

    expect(getSessionState().isPasscodeSet).toBe(false);
  });

  it('pauses the periodic sync when the app goes to background, not on inactive', async () => {
    startLifecycle();
    await flushPromises();

    appState.emitAppStateChange('inactive');
    expect(services.rosterSync.notifyAppBackgrounded).not.toHaveBeenCalled();
    appState.emitAppStateChange('background');
    expect(services.rosterSync.notifyAppBackgrounded).toHaveBeenCalledTimes(1);
  });

  it('stops the lock, sync, midnight reset and AppState listener', async () => {
    const appLifecycle = startLifecycle();
    await flushPromises();

    appLifecycle.stop();

    expect(stopAppLockMock).toHaveBeenCalledTimes(1);
    expect(services.rosterSync.stop).toHaveBeenCalledTimes(1);
    expect(services.midnightReset.stop).toHaveBeenCalledTimes(1);
    expect(appState.changeListeners.size).toBe(0);
  });

  it('does not start sync when stopped while the session was still initialising', async () => {
    const initialization = createDeferred<'activated'>();
    initializeDeviceSessionMock.mockReturnValue(initialization.promise);
    const appLifecycle = startLifecycle();
    appLifecycle.stop();

    initialization.resolve('activated');
    await flushPromises();

    expect(services.rosterSync.start).not.toHaveBeenCalled();
    expect(services.midnightReset.start).not.toHaveBeenCalled();
    expect(startupStatuses).toEqual(['starting']);
  });
});
