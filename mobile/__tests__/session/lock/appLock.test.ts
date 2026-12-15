import type { AppStateStatus } from 'react-native';

import {
  recordAppActivity,
  startAppLock,
  stopAppLock,
  unlockApp,
} from '../../../src/session/appLock';
import type { AppStateSource } from '../../../src/session/lockController';
import { requestReauthentication } from '../../../src/session/reauth';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';

jest.mock('../../../src/session/reauth', () => ({
  requestReauthentication: jest.fn(),
}));

const requestReauthenticationMock = jest.mocked(requestReauthentication);

const FIVE_MINUTES_MILLISECONDS = 5 * 60_000;
const UNLOCK_PROMPT_REASON = 'Unlock Trail Monitor Tags';

function createFakeAppStateSource() {
  let changeListener: ((nextAppState: AppStateStatus) => void) | null = null;
  let currentState: AppStateStatus = 'active';
  const fakeAppStateSource: AppStateSource = {
    getCurrentState: () => currentState,
    addChangeListener: (listener) => {
      changeListener = listener;
      return {
        remove: () => {
          changeListener = null;
        },
      };
    },
  };
  const emitAppStateChange = (nextAppState: AppStateStatus) => {
    currentState = nextAppState;
    changeListener?.(nextAppState);
  };
  return { fakeAppStateSource, emitAppStateChange };
}

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

// Counts store writes of isLocked: true (including no-change writes) to catch duplicate locks.
function countLockWrites() {
  const lockWriteCount = { value: 0 };
  const originalSetLocked = getSessionState().setLocked;
  const setLockedSpy = jest.fn((isLocked: boolean) => {
    if (isLocked) lockWriteCount.value += 1;
    originalSetLocked(isLocked);
  });
  sessionStore.setState({ setLocked: setLockedSpy });
  return lockWriteCount;
}

function startAppLockWithFakeAppState(onReturnedFromBackground?: (duration: number) => void) {
  const appState = createFakeAppStateSource();
  startAppLock({ appStateSource: appState.fakeAppStateSource, onReturnedFromBackground });
  return appState;
}

async function startUnlockedAppLock(onReturnedFromBackground?: (duration: number) => void) {
  const appState = startAppLockWithFakeAppState(onReturnedFromBackground);
  requestReauthenticationMock.mockResolvedValueOnce(true);
  await expect(unlockApp(UNLOCK_PROMPT_REASON)).resolves.toBe(true);
  return appState;
}

const originalSetLocked = sessionStore.getState().setLocked;

beforeEach(() => {
  jest.useFakeTimers();
  resetSessionStoreForTests();
  sessionStore.setState({ setLocked: originalSetLocked });
  requestReauthenticationMock.mockReset();
});

afterEach(() => {
  stopAppLock();
  jest.useRealTimers();
});

describe('startAppLock / stopAppLock', () => {
  it('starts locked (cold start) and throws when started twice', () => {
    startAppLockWithFakeAppState();

    expect(getSessionState().isLocked).toBe(true);
    expect(() => startAppLockWithFakeAppState()).toThrow(/already started/);
  });

  it('can be started again after stop', () => {
    startAppLockWithFakeAppState();
    stopAppLock();
    expect(() => startAppLockWithFakeAppState()).not.toThrow();
  });

  it('stops the idle timer and the store subscription', async () => {
    await startUnlockedAppLock();
    stopAppLock();

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(getSessionState().isLocked).toBe(false);
  });
});

describe('unlockApp', () => {
  it('unlocks the store after a successful prompt and starts the idle countdown', async () => {
    startAppLockWithFakeAppState();
    requestReauthenticationMock.mockResolvedValueOnce(true);

    await expect(unlockApp(UNLOCK_PROMPT_REASON)).resolves.toBe(true);

    expect(requestReauthenticationMock).toHaveBeenCalledWith(UNLOCK_PROMPT_REASON);
    expect(getSessionState().isLocked).toBe(false);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(getSessionState().isLocked).toBe(true);
  });

  it('stays locked when the prompt fails or is cancelled', async () => {
    startAppLockWithFakeAppState();
    requestReauthenticationMock.mockResolvedValueOnce(false);

    await expect(unlockApp(UNLOCK_PROMPT_REASON)).resolves.toBe(false);

    expect(getSessionState().isLocked).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not unlock when a wipe happened while the prompt was up', async () => {
    startAppLockWithFakeAppState();
    const prompt = createDeferred<boolean>();
    requestReauthenticationMock.mockReturnValueOnce(prompt.promise);

    const unlock = unlockApp(UNLOCK_PROMPT_REASON);
    sessionStore.setState((state) => ({ sessionGeneration: state.sessionGeneration + 1 }));
    prompt.resolve(true);

    await expect(unlock).resolves.toBe(false);
    expect(getSessionState().isLocked).toBe(true);
  });

  it('does not unlock when the app lock was stopped while the prompt was up', async () => {
    startAppLockWithFakeAppState();
    const prompt = createDeferred<boolean>();
    requestReauthenticationMock.mockReturnValueOnce(prompt.promise);

    const unlock = unlockApp(UNLOCK_PROMPT_REASON);
    stopAppLock();
    prompt.resolve(true);

    await expect(unlock).resolves.toBe(false);
    expect(getSessionState().isLocked).toBe(true);
  });

  it('throws when the app lock is not started', async () => {
    await expect(unlockApp(UNLOCK_PROMPT_REASON)).rejects.toThrow(/not started/);
    expect(requestReauthenticationMock).not.toHaveBeenCalled();
  });
});

describe('lock rules write to the store', () => {
  it('locks the store after 5 min idle, once', async () => {
    await startUnlockedAppLock();
    const lockWriteCount = countLockWrites();

    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS * 3);

    expect(getSessionState().isLocked).toBe(true);
    expect(lockWriteCount.value).toBe(1);
  });

  it('recordAppActivity (touch or accepted scan) restarts the idle countdown', async () => {
    await startUnlockedAppLock();

    jest.advanceTimersByTime(4 * 60_000);
    recordAppActivity();
    jest.advanceTimersByTime(4 * 60_000);

    expect(getSessionState().isLocked).toBe(false);
  });

  it('recordAppActivity is a no-op when the app lock is not started', () => {
    expect(() => recordAppActivity()).not.toThrow();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('mirrors the privacy cover into the store', async () => {
    const { emitAppStateChange } = await startUnlockedAppLock();

    emitAppStateChange('inactive');
    expect(getSessionState().isPrivacyCoverVisible).toBe(true);
    emitAppStateChange('active');
    expect(getSessionState().isPrivacyCoverVisible).toBe(false);
  });

  it('reads the store prompt flag: no cover during the app own Face ID prompt', async () => {
    const { emitAppStateChange } = await startUnlockedAppLock();

    getSessionState().setAuthenticationPromptInProgress(true);
    emitAppStateChange('inactive');

    expect(getSessionState().isPrivacyCoverVisible).toBe(false);
  });
});

describe('external lock sync (wipe / activation write isLocked: true)', () => {
  it('tells the controller, so the idle timer stops and no duplicate lock follows', async () => {
    await startUnlockedAppLock();
    const lockWriteCount = countLockWrites();

    sessionStore.setState({ isLocked: true });

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS * 2);
    expect(lockWriteCount.value).toBe(0);
    expect(getSessionState().isLocked).toBe(true);
  });

  it('a later unlock works normally after an external lock', async () => {
    await startUnlockedAppLock();
    sessionStore.setState({ isLocked: true });
    requestReauthenticationMock.mockResolvedValueOnce(true);

    await expect(unlockApp(UNLOCK_PROMPT_REASON)).resolves.toBe(true);

    expect(getSessionState().isLocked).toBe(false);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(getSessionState().isLocked).toBe(true);
  });

  it('mirrors an external isLocked: false so the idle lock still fires afterwards', async () => {
    startAppLockWithFakeAppState();

    getSessionState().setLocked(false);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);

    expect(getSessionState().isLocked).toBe(true);
  });
});

describe('onReturnedFromBackground', () => {
  it('fires once with the duration on background -> active, not on inactive -> active', async () => {
    const onReturnedFromBackground = jest.fn();
    const { emitAppStateChange } = await startUnlockedAppLock(onReturnedFromBackground);

    emitAppStateChange('inactive');
    emitAppStateChange('active');
    expect(onReturnedFromBackground).not.toHaveBeenCalled();

    emitAppStateChange('background');
    jest.advanceTimersByTime(60_000);
    emitAppStateChange('active');

    expect(onReturnedFromBackground).toHaveBeenCalledTimes(1);
    expect(onReturnedFromBackground).toHaveBeenCalledWith(60_000);
    expect(getSessionState().isLocked).toBe(false);
  });

  it('a long background locks the store before the callback runs', async () => {
    const isLockedWhenCalled: boolean[] = [];
    const { emitAppStateChange } = await startUnlockedAppLock(() =>
      isLockedWhenCalled.push(getSessionState().isLocked),
    );

    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');

    expect(isLockedWhenCalled).toEqual([true]);
  });
});
