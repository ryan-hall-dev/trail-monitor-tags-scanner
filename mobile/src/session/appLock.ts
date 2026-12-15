// The app's ONE lock controller, wired to the session store (plan Decisions, Lock Q9). Screens and
// the root layout use only this module; nothing else creates a lock controller.
//
// Lock state is kept in sync both ways:
// - controller -> store: the lock rules (cold start, background, idle) call onLockRequired, which
//   is the only place that sets `isLocked` true from lock rules.
// - store -> controller: a wipe or a fresh activation (deviceSession.ts) writes `isLocked: true`
//   straight into the store; the store subscription forwards it with lockNow(). An `isLocked`
//   false written elsewhere is mirrored with notifyUnlocked() so the idle timer runs again, but
//   unlocking should always go through unlockApp() (which authenticates first).
//
// Every accepted scan must call recordAppActivity(): marshals scan without touching the screen,
// and the idle lock must not fire in the middle of a queue of riders.
import {
  createLockController,
  type LockController,
  type LockControllerOptions,
} from './lockController';
import { requestReauthentication } from './reauth';
import { getSessionState, sessionStore } from './sessionStore';

export type StartAppLockOptions = Pick<
  LockControllerOptions,
  'onReturnedFromBackground' | 'appStateSource'
>;

let appLockController: LockController | null = null;
let unsubscribeFromSessionStore: (() => void) | null = null;

/**
 * Starts the lock rules and requires an unlock (cold start). Call once from the root layout.
 * `onReturnedFromBackground` fires once per true background -> foreground return (never for the
 * `inactive` caused by Face ID or permission prompts), with the wall-clock time spent away.
 * `appStateSource` is for tests. Throws if already started.
 */
export function startAppLock(options: StartAppLockOptions = {}): void {
  if (appLockController !== null) {
    throw new Error('App lock is already started; call stopAppLock() first.');
  }
  const lockController = createLockController({
    ...options,
    isAuthenticationPromptInProgress: () => getSessionState().isAuthenticationPromptInProgress,
    onLockRequired: () => {
      if (!getSessionState().isLocked) getSessionState().setLocked(true);
    },
    onPrivacyCoverChange: (isPrivacyCoverVisible) =>
      getSessionState().setPrivacyCoverVisible(isPrivacyCoverVisible),
  });
  appLockController = lockController;
  unsubscribeFromSessionStore = sessionStore.subscribe((state, previousState) => {
    if (state.isLocked === previousState.isLocked) return;
    const isControllerLocked = lockController.getState().isLocked;
    if (state.isLocked && !isControllerLocked) lockController.lockNow();
    if (!state.isLocked && isControllerLocked) lockController.notifyUnlocked();
  });
  lockController.start();
}

/** Stops the lock rules (AppState subscription, idle timer, store subscription). */
export function stopAppLock(): void {
  unsubscribeFromSessionStore?.();
  unsubscribeFromSessionStore = null;
  appLockController?.stop();
  appLockController = null;
}

/**
 * Shows the device-owner prompt and unlocks the app only if it succeeded. Resolves false when the
 * prompt failed or was cancelled, or when a wipe or the lock being stopped happened while the
 * prompt was up (that unlock belongs to a session that no longer exists). Throws if not started.
 */
export async function unlockApp(promptReason: string): Promise<boolean> {
  const lockController = appLockController;
  if (lockController === null) {
    throw new Error('App lock is not started; call startAppLock() first.');
  }
  const sessionGenerationAtPrompt = getSessionState().sessionGeneration;
  const isAuthenticated = await requestReauthentication(promptReason);
  if (!isAuthenticated) return false;
  if (appLockController !== lockController) return false;
  if (getSessionState().sessionGeneration !== sessionGenerationAtPrompt) return false;
  lockController.notifyUnlocked();
  getSessionState().setLocked(false);
  return true;
}

/**
 * Restarts the idle countdown. Call on user interaction AND on every accepted scan. A no-op while
 * the app lock is not started.
 */
export function recordAppActivity(): void {
  appLockController?.recordUserActivity();
}
