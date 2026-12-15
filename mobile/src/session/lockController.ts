// App lock rules (plan Decisions, Lock Q9). Unlock is required on cold start, on return to the
// foreground after 5 min or more in `background`, and after 5 min idle in the foreground.
//
// `inactive` never starts the background clock: Face ID, passcode and permission prompts (and the
// app switcher peek) fire `inactive`, and locking on them would loop the unlock prompt. The
// privacy cover shows on `inactive`/`background` so the app switcher snapshot hides rider data,
// except while the app's own authentication prompt is up, where the cover would flash behind it.
//
// A `background` during the app's own prompt (rare: the user leaves mid-prompt) is treated as a
// normal background: the cover shows and the background clock starts. Erring towards locking is
// the safe choice for a screen that can expose emergency contacts.
//
// Every accepted scan must count as user activity (recordUserActivity, or recordAppActivity in
// appLock.ts): a marshal scanning a queue of riders may never touch the screen, and the idle lock
// must not fire mid-queue.
//
// The background duration uses the wall clock (Date.now): a manual device clock change while the
// app is backgrounded can shorten or lengthen it. Low risk: changing the clock needs an unlocked
// device, and the cold-start and idle locks still apply.
//
// Everything platform-facing is injected so the rules are unit-testable with fake timers and can
// be wired to the session store without this module knowing about it (appLock.ts does that).
import { AppState, type AppStateStatus } from 'react-native';

export const DEFAULT_LOCK_AFTER_BACKGROUND_MILLISECONDS = 5 * 60_000;
export const DEFAULT_LOCK_AFTER_IDLE_MILLISECONDS = 5 * 60_000;

/** The slice of React Native's AppState the controller needs; tests pass a fake. */
export interface AppStateSource {
  getCurrentState(): AppStateStatus;
  addChangeListener(listener: (nextAppState: AppStateStatus) => void): { remove(): void };
}

const KNOWN_APP_STATE_STATUSES: readonly AppStateStatus[] = [
  'active',
  'inactive',
  'background',
  'extension',
  'unknown',
];

const reactNativeAppStateSource: AppStateSource = {
  // RN types currentState as a loose string that is null until the native side reports in.
  getCurrentState: () =>
    KNOWN_APP_STATE_STATUSES.find((status) => status === AppState.currentState) ?? 'unknown',
  addChangeListener: (listener) =>
    AppState.addEventListener('change', (nextAppState) => listener(nextAppState)),
};

// 'unknown' (state not reported yet) counts as foreground so the cover never sticks on launch.
function isAppHiddenFromUser(appStateStatus: AppStateStatus): boolean {
  return appStateStatus === 'inactive' || appStateStatus === 'background';
}

type TimeoutHandle = ReturnType<typeof setTimeout>;

export interface LockControllerOptions {
  isAuthenticationPromptInProgress: () => boolean;
  onLockRequired: () => void;
  onPrivacyCoverChange: (isPrivacyCoverVisible: boolean) => void;
  /**
   * Called once per true `background` -> foreground return (after any lock it causes), with the
   * wall-clock time spent away. Never called for `inactive` -> `active` (Face ID, permission
   * prompts, Control Center, app switcher peek). Use it for on-foreground work such as re-checking
   * the device passcode or a roster sync.
   */
  onReturnedFromBackground?: (backgroundDurationMilliseconds: number) => void;
  appStateSource?: AppStateSource;
  getCurrentTimeMilliseconds?: () => number;
  scheduleTimeout?: (callback: () => void, delayMilliseconds: number) => TimeoutHandle;
  cancelTimeout?: (timeoutHandle: TimeoutHandle) => void;
  lockAfterBackgroundMilliseconds?: number;
  lockAfterIdleMilliseconds?: number;
}

export interface LockControllerState {
  isLocked: boolean;
  isPrivacyCoverVisible: boolean;
  appStateStatus: AppStateStatus;
}

export interface LockController {
  /** Subscribes to AppState and requires an unlock (cold start). Throws if already started. */
  start(): void;
  /** Removes the AppState subscription and cancels the idle timer. */
  stop(): void;
  /**
   * Call on user interaction AND on every accepted scan (marshals scan without touching the
   * screen); restarts the idle countdown.
   */
  recordUserActivity(): void;
  /** Call after a successful unlock; clears the lock and restarts the idle countdown. */
  notifyUnlocked(): void;
  /** Locks immediately (e.g. a manual lock action). No-op if already locked. */
  lockNow(): void;
  getState(): LockControllerState;
}

export function createLockController(options: LockControllerOptions): LockController {
  const {
    isAuthenticationPromptInProgress,
    onLockRequired,
    onPrivacyCoverChange,
    onReturnedFromBackground,
    appStateSource = reactNativeAppStateSource,
    getCurrentTimeMilliseconds = Date.now,
    scheduleTimeout = (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
    cancelTimeout = (timeoutHandle) => clearTimeout(timeoutHandle),
    lockAfterBackgroundMilliseconds = DEFAULT_LOCK_AFTER_BACKGROUND_MILLISECONDS,
    lockAfterIdleMilliseconds = DEFAULT_LOCK_AFTER_IDLE_MILLISECONDS,
  } = options;

  let isRunning = false;
  let isLocked = false;
  let isPrivacyCoverVisible = false;
  let appStateStatus: AppStateStatus = appStateSource.getCurrentState();
  let backgroundedAtMilliseconds: number | null = null;
  let idleTimeoutHandle: TimeoutHandle | null = null;
  let appStateSubscription: { remove(): void } | null = null;

  function cancelIdleTimer(): void {
    if (idleTimeoutHandle === null) return;
    cancelTimeout(idleTimeoutHandle);
    idleTimeoutHandle = null;
  }

  // The idle countdown only runs while the user could be looking at unlocked content.
  function restartIdleTimerIfApplicable(): void {
    cancelIdleTimer();
    if (!isRunning || isLocked || isAppHiddenFromUser(appStateStatus)) return;
    idleTimeoutHandle = scheduleTimeout(() => {
      idleTimeoutHandle = null;
      requireLock();
    }, lockAfterIdleMilliseconds);
  }

  function requireLock(): void {
    if (isLocked) return;
    isLocked = true;
    cancelIdleTimer();
    onLockRequired();
  }

  function setPrivacyCoverVisible(nextIsPrivacyCoverVisible: boolean): void {
    if (isPrivacyCoverVisible === nextIsPrivacyCoverVisible) return;
    isPrivacyCoverVisible = nextIsPrivacyCoverVisible;
    onPrivacyCoverChange(nextIsPrivacyCoverVisible);
  }

  function handleAppStateChange(nextAppState: AppStateStatus): void {
    if (nextAppState === 'inactive' && isAuthenticationPromptInProgress()) return;
    appStateStatus = nextAppState;

    if (!isAppHiddenFromUser(nextAppState)) {
      // Null when the app only went `inactive`: that is not a return from the background.
      const backgroundDurationMilliseconds =
        backgroundedAtMilliseconds === null
          ? null
          : getCurrentTimeMilliseconds() - backgroundedAtMilliseconds;
      backgroundedAtMilliseconds = null;
      // Lock before dropping the cover so unlocked content never flashes on return.
      if (
        backgroundDurationMilliseconds !== null &&
        backgroundDurationMilliseconds >= lockAfterBackgroundMilliseconds
      ) {
        requireLock();
      }
      setPrivacyCoverVisible(false);
      restartIdleTimerIfApplicable();
      if (backgroundDurationMilliseconds !== null) {
        onReturnedFromBackground?.(backgroundDurationMilliseconds);
      }
      return;
    }

    cancelIdleTimer();
    setPrivacyCoverVisible(true);
    // Keep the first timestamp across background -> inactive -> background hops.
    if (nextAppState === 'background' && backgroundedAtMilliseconds === null) {
      backgroundedAtMilliseconds = getCurrentTimeMilliseconds();
    }
  }

  return {
    start() {
      if (isRunning) throw new Error('Lock controller is already started; call stop() first.');
      isRunning = true;
      isLocked = false;
      backgroundedAtMilliseconds = null;
      appStateStatus = appStateSource.getCurrentState();
      appStateSubscription = appStateSource.addChangeListener(handleAppStateChange);
      setPrivacyCoverVisible(isAppHiddenFromUser(appStateStatus));
      requireLock();
    },
    stop() {
      isRunning = false;
      cancelIdleTimer();
      appStateSubscription?.remove();
      appStateSubscription = null;
    },
    recordUserActivity() {
      if (idleTimeoutHandle === null) return;
      restartIdleTimerIfApplicable();
    },
    notifyUnlocked() {
      isLocked = false;
      restartIdleTimerIfApplicable();
    },
    lockNow() {
      requireLock();
    },
    getState() {
      return { isLocked, isPrivacyCoverVisible, appStateStatus };
    },
  };
}
