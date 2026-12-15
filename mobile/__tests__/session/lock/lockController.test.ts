import { AppState, type AppStateStatus } from 'react-native';

import {
  createLockController,
  type AppStateSource,
  type LockControllerOptions,
} from '../../../src/session/lockController';

const FIVE_MINUTES_MILLISECONDS = 5 * 60_000;
const JUST_UNDER_FIVE_MINUTES_MILLISECONDS = FIVE_MINUTES_MILLISECONDS - 1_000;

function createFakeAppStateSource(initialState: AppStateStatus = 'active') {
  let changeListener: ((nextAppState: AppStateStatus) => void) | null = null;
  const removeSubscription = jest.fn(() => {
    changeListener = null;
  });
  let currentState = initialState;
  const fakeAppStateSource: AppStateSource = {
    getCurrentState: () => currentState,
    addChangeListener: (listener) => {
      changeListener = listener;
      return { remove: removeSubscription };
    },
  };
  const emitAppStateChange = (nextAppState: AppStateStatus) => {
    currentState = nextAppState;
    changeListener?.(nextAppState);
  };
  const hasListener = () => changeListener !== null;
  return { fakeAppStateSource, emitAppStateChange, removeSubscription, hasListener };
}

function createStartedUnlockedController(overrides: Partial<LockControllerOptions> = {}) {
  const appState = createFakeAppStateSource();
  let isPromptInProgress = false;
  const onLockRequired = jest.fn();
  const onPrivacyCoverChange = jest.fn();
  const lockController = createLockController({
    appStateSource: appState.fakeAppStateSource,
    isAuthenticationPromptInProgress: () => isPromptInProgress,
    onLockRequired,
    onPrivacyCoverChange,
    ...overrides,
  });
  lockController.start();
  lockController.notifyUnlocked();
  onLockRequired.mockClear();
  const setPromptInProgress = (nextIsPromptInProgress: boolean) => {
    isPromptInProgress = nextIsPromptInProgress;
  };
  return { lockController, onLockRequired, onPrivacyCoverChange, setPromptInProgress, ...appState };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('cold start', () => {
  it('requires a lock exactly once on start()', () => {
    const { fakeAppStateSource } = createFakeAppStateSource();
    const onLockRequired = jest.fn();
    const lockController = createLockController({
      appStateSource: fakeAppStateSource,
      isAuthenticationPromptInProgress: () => false,
      onLockRequired,
      onPrivacyCoverChange: jest.fn(),
    });

    lockController.start();

    expect(onLockRequired).toHaveBeenCalledTimes(1);
    expect(lockController.getState()).toEqual({
      isLocked: true,
      isPrivacyCoverVisible: false,
      appStateStatus: 'active',
    });
  });

  it('does not run the idle timer while locked after cold start', () => {
    const { fakeAppStateSource } = createFakeAppStateSource();
    const onLockRequired = jest.fn();
    const lockController = createLockController({
      appStateSource: fakeAppStateSource,
      isAuthenticationPromptInProgress: () => false,
      onLockRequired,
      onPrivacyCoverChange: jest.fn(),
    });
    lockController.start();

    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS * 3);

    expect(onLockRequired).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('shows the privacy cover when started outside the foreground', () => {
    const { fakeAppStateSource } = createFakeAppStateSource('background');
    const onPrivacyCoverChange = jest.fn();
    const lockController = createLockController({
      appStateSource: fakeAppStateSource,
      isAuthenticationPromptInProgress: () => false,
      onLockRequired: jest.fn(),
      onPrivacyCoverChange,
    });

    lockController.start();

    expect(onPrivacyCoverChange).toHaveBeenCalledWith(true);
  });

  it('throws when started twice', () => {
    const { lockController } = createStartedUnlockedController();
    expect(() => lockController.start()).toThrow(/already started/);
  });
});

describe('inactive (Face ID / permission prompts, app switcher peek)', () => {
  it('never starts the background clock, however long it lasts', () => {
    const { lockController, onLockRequired, emitAppStateChange } =
      createStartedUnlockedController();

    emitAppStateChange('inactive');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS * 2);
    emitAppStateChange('active');

    expect(onLockRequired).not.toHaveBeenCalled();
    expect(lockController.getState().isLocked).toBe(false);
  });

  it('pauses the idle timer while inactive', () => {
    const { onLockRequired, emitAppStateChange } = createStartedUnlockedController();

    emitAppStateChange('inactive');

    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).not.toHaveBeenCalled();
  });

  it('during the app own prompt: no cover, no timers, state ignored', () => {
    const {
      lockController,
      onLockRequired,
      onPrivacyCoverChange,
      emitAppStateChange,
      setPromptInProgress,
    } = createStartedUnlockedController();

    setPromptInProgress(true);
    emitAppStateChange('inactive');

    expect(onPrivacyCoverChange).not.toHaveBeenCalled();
    expect(lockController.getState().appStateStatus).toBe('active');

    setPromptInProgress(false);
    emitAppStateChange('active');
    expect(onPrivacyCoverChange).not.toHaveBeenCalled();
    expect(onLockRequired).not.toHaveBeenCalled();
  });
});

describe('background', () => {
  it('does not lock after 4:59 in background', () => {
    const { lockController, onLockRequired, emitAppStateChange } =
      createStartedUnlockedController();

    emitAppStateChange('inactive');
    emitAppStateChange('background');
    jest.advanceTimersByTime(JUST_UNDER_FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');

    expect(onLockRequired).not.toHaveBeenCalled();
    expect(lockController.getState().isLocked).toBe(false);
  });

  it('locks on return after exactly 5:00 in background', () => {
    const { lockController, onLockRequired, emitAppStateChange } =
      createStartedUnlockedController();

    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).not.toHaveBeenCalled();
    emitAppStateChange('active');

    expect(onLockRequired).toHaveBeenCalledTimes(1);
    expect(lockController.getState().isLocked).toBe(true);
  });

  it('measures from the first background across background -> inactive -> background hops', () => {
    const { onLockRequired, emitAppStateChange } = createStartedUnlockedController();

    emitAppStateChange('background');
    jest.advanceTimersByTime(3 * 60_000);
    emitAppStateChange('inactive');
    emitAppStateChange('background');
    jest.advanceTimersByTime(2 * 60_000);
    emitAppStateChange('active');

    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });

  it('starts a fresh background clock after each return to active', () => {
    const { onLockRequired, emitAppStateChange } = createStartedUnlockedController();

    emitAppStateChange('background');
    jest.advanceTimersByTime(4 * 60_000);
    emitAppStateChange('active');
    emitAppStateChange('background');
    jest.advanceTimersByTime(4 * 60_000);
    emitAppStateChange('active');

    expect(onLockRequired).not.toHaveBeenCalled();
  });

  it('treats a background during the app own prompt as a normal background', () => {
    const { onLockRequired, onPrivacyCoverChange, emitAppStateChange, setPromptInProgress } =
      createStartedUnlockedController();

    setPromptInProgress(true);
    emitAppStateChange('inactive');
    emitAppStateChange('background');

    expect(onPrivacyCoverChange).toHaveBeenLastCalledWith(true);
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    setPromptInProgress(false);
    emitAppStateChange('active');
    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });

  it('pauses the idle timer while backgrounded and restarts it on return', () => {
    const { onLockRequired, emitAppStateChange } = createStartedUnlockedController();

    jest.advanceTimersByTime(4 * 60_000);
    emitAppStateChange('background');
    jest.advanceTimersByTime(60_000);
    emitAppStateChange('active');
    jest.advanceTimersByTime(JUST_UNDER_FIVE_MINUTES_MILLISECONDS);

    expect(onLockRequired).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1_000);
    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });
});

describe('onReturnedFromBackground', () => {
  it('does not fire for inactive -> active (Face ID, permission prompt, Control Center)', () => {
    const onReturnedFromBackground = jest.fn();
    const { emitAppStateChange, setPromptInProgress } = createStartedUnlockedController({
      onReturnedFromBackground,
    });

    emitAppStateChange('inactive');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');
    setPromptInProgress(true);
    emitAppStateChange('inactive');
    setPromptInProgress(false);
    emitAppStateChange('active');

    expect(onReturnedFromBackground).not.toHaveBeenCalled();
  });

  it('fires once per background -> active return with the time spent away', () => {
    const onReturnedFromBackground = jest.fn();
    const { emitAppStateChange } = createStartedUnlockedController({ onReturnedFromBackground });

    emitAppStateChange('inactive');
    emitAppStateChange('background');
    jest.advanceTimersByTime(90_000);
    emitAppStateChange('inactive');
    emitAppStateChange('active');
    emitAppStateChange('active');

    expect(onReturnedFromBackground).toHaveBeenCalledTimes(1);
    expect(onReturnedFromBackground).toHaveBeenCalledWith(90_000);
  });

  it('fires after the lock it causes and after the cover drops', () => {
    const callOrder: string[] = [];
    const { emitAppStateChange } = createStartedUnlockedController({
      onLockRequired: () => callOrder.push('lock'),
      onPrivacyCoverChange: (isVisible) => callOrder.push(isVisible ? 'cover' : 'uncover'),
      onReturnedFromBackground: () => callOrder.push('returned'),
    });

    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');

    // The first 'lock' comes from the cold start in the helper.
    expect(callOrder).toEqual(['lock', 'cover', 'lock', 'uncover', 'returned']);
  });
});

describe('idle', () => {
  it('does not lock after 4:59 idle', () => {
    const { onLockRequired } = createStartedUnlockedController();
    jest.advanceTimersByTime(JUST_UNDER_FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).not.toHaveBeenCalled();
  });

  it('locks after 5:00 idle', () => {
    const { lockController, onLockRequired } = createStartedUnlockedController();
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).toHaveBeenCalledTimes(1);
    expect(lockController.getState().isLocked).toBe(true);
  });

  it('restarts the countdown on user activity', () => {
    const { lockController, onLockRequired } = createStartedUnlockedController();

    jest.advanceTimersByTime(4 * 60_000);
    lockController.recordUserActivity();
    jest.advanceTimersByTime(JUST_UNDER_FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1_000);
    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });

  it('user activity while locked does not start the idle timer', () => {
    const { lockController } = createStartedUnlockedController();
    lockController.lockNow();
    lockController.recordUserActivity();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('restarts the countdown on unlock', () => {
    const { lockController, onLockRequired } = createStartedUnlockedController();
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).toHaveBeenCalledTimes(1);

    lockController.notifyUnlocked();
    jest.advanceTimersByTime(JUST_UNDER_FIVE_MINUTES_MILLISECONDS);
    expect(onLockRequired).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1_000);
    expect(onLockRequired).toHaveBeenCalledTimes(2);
  });

  it('honours custom durations', () => {
    const { onLockRequired } = createStartedUnlockedController({
      lockAfterIdleMilliseconds: 1_000,
    });
    jest.advanceTimersByTime(1_000);
    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });
});

describe('privacy cover', () => {
  it('shows on inactive and background, hides on active', () => {
    const { lockController, onPrivacyCoverChange, emitAppStateChange } =
      createStartedUnlockedController();

    emitAppStateChange('inactive');
    expect(onPrivacyCoverChange).toHaveBeenLastCalledWith(true);
    emitAppStateChange('background');
    expect(lockController.getState().isPrivacyCoverVisible).toBe(true);
    emitAppStateChange('active');
    expect(onPrivacyCoverChange).toHaveBeenLastCalledWith(false);
    expect(lockController.getState().isPrivacyCoverVisible).toBe(false);
    // Only real visibility changes are reported.
    expect(onPrivacyCoverChange.mock.calls).toEqual([[true], [false]]);
  });

  it('requires the lock before hiding the cover on a long return', () => {
    const callOrder: string[] = [];
    const { emitAppStateChange } = createStartedUnlockedController({
      onLockRequired: () => callOrder.push('lock'),
      onPrivacyCoverChange: (isVisible) => callOrder.push(isVisible ? 'cover' : 'uncover'),
    });

    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');

    // The first 'lock' comes from the cold start in the helper.
    expect(callOrder).toEqual(['lock', 'cover', 'lock', 'uncover']);
  });
});

describe('duplicate lock callbacks', () => {
  it('fires onLockRequired once while locked, whatever triggers again', () => {
    const { lockController, onLockRequired, emitAppStateChange } =
      createStartedUnlockedController();

    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    lockController.lockNow();
    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);
    emitAppStateChange('active');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS);

    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });

  it('fires again after notifyUnlocked resets the lock', () => {
    const { lockController, onLockRequired } = createStartedUnlockedController();
    lockController.lockNow();
    lockController.notifyUnlocked();
    lockController.lockNow();
    expect(onLockRequired).toHaveBeenCalledTimes(2);
  });
});

describe('stop()', () => {
  it('removes the AppState subscription and cancels the idle timer', () => {
    const { lockController, onLockRequired, removeSubscription, hasListener, emitAppStateChange } =
      createStartedUnlockedController();
    expect(jest.getTimerCount()).toBe(1);

    lockController.stop();

    expect(removeSubscription).toHaveBeenCalledTimes(1);
    expect(hasListener()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    lockController.recordUserActivity();
    lockController.notifyUnlocked();
    expect(jest.getTimerCount()).toBe(0);
    emitAppStateChange('background');
    jest.advanceTimersByTime(FIVE_MINUTES_MILLISECONDS * 2);
    expect(onLockRequired).not.toHaveBeenCalled();
  });

  it('can be started again after stop, requiring a fresh lock', () => {
    const { lockController, onLockRequired } = createStartedUnlockedController();
    lockController.stop();
    lockController.start();
    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });
});

describe('defaults', () => {
  it('uses the injected clock for the background duration', () => {
    let fakeNowMilliseconds = 1_000_000;
    const { onLockRequired, emitAppStateChange } = createStartedUnlockedController({
      getCurrentTimeMilliseconds: () => fakeNowMilliseconds,
    });

    emitAppStateChange('background');
    fakeNowMilliseconds += FIVE_MINUTES_MILLISECONDS;
    emitAppStateChange('active');

    expect(onLockRequired).toHaveBeenCalledTimes(1);
  });
});

describe('default React Native AppState source', () => {
  it('subscribes to AppState change events and unsubscribes on stop', () => {
    const removeSubscription = jest.fn();
    let reactNativeListener: ((nextAppState: AppStateStatus) => void) | undefined;
    const addEventListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_eventType, listener) => {
        reactNativeListener = listener as (nextAppState: AppStateStatus) => void;
        return { remove: removeSubscription } as unknown as ReturnType<
          typeof AppState.addEventListener
        >;
      });
    const onPrivacyCoverChange = jest.fn();
    const lockController = createLockController({
      isAuthenticationPromptInProgress: () => false,
      onLockRequired: jest.fn(),
      onPrivacyCoverChange,
    });

    lockController.start();
    reactNativeListener?.('background');
    lockController.stop();

    expect(addEventListenerSpy).toHaveBeenCalledWith('change', expect.any(Function));
    expect(onPrivacyCoverChange).toHaveBeenLastCalledWith(true);
    expect(removeSubscription).toHaveBeenCalledTimes(1);
    addEventListenerSpy.mockRestore();
  });
});
