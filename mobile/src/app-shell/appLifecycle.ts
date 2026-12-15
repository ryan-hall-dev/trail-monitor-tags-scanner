// App-wide lifecycle wiring (plan Log 2026-12-16 "Phase 4 wiring rules"), started once by the root
// layout through AppShellProvider:
// 1. The app lock starts first (cold start is locked, Q9), so the privacy cover and the lock rules
//    already apply while the session is still loading.
// 2. initializeDeviceSession() runs; only after it succeeds do the roster sync and the midnight
//    reset start, because both read the session and the encrypted database it opens.
// 3. A true return from `background` re-checks the device passcode, syncs and runs the midnight
//    reset (timers do not run while iOS suspends the app). Going to `background` pauses the
//    periodic sync.
// A failed startup fails closed: the session stays 'unknown' (the gate shows no screen), the error
// kind is logged and the caller shows a retry. Never unlock here: only unlockApp() does that.
import { AppState, type AppStateStatus } from 'react-native';

import { logger } from '../logging/logger';
import { startAppLock, stopAppLock } from '../session/appLock';
import { initializeDeviceSession } from '../session/deviceSession';
import type { AppStateSource } from '../session/lockController';
import type { MidnightReset } from '../session/midnightReset';
import { refreshDevicePasscodeStatus } from '../session/reauth';
import type { RosterSyncController } from '../session/rosterSync';
import { getSessionState } from '../session/sessionStore';

export type AppStartupStatus = 'starting' | 'ready' | 'failed';

export interface AppLifecycleOptions {
  rosterSync: RosterSyncController;
  midnightReset: MidnightReset;
  onStartupStatusChange: (startupStatus: AppStartupStatus) => void;
  /** Tests pass a fake; it must support more than one listener (the lock adds its own). */
  appStateSource?: AppStateSource;
}

export interface AppLifecycle {
  /** Runs the startup again after a failure. No-op unless the last startup failed. */
  retryStartup(): void;
  /** Stops the lock, sync, midnight reset and AppState listener. */
  stop(): void;
}

function addReactNativeAppStateListener(listener: (nextAppState: AppStateStatus) => void) {
  return AppState.addEventListener('change', listener);
}

// Fail closed like startup does: an unknown passcode status must never keep a session usable.
async function refreshDevicePasscodeStatusOrAssumeNone(): Promise<void> {
  try {
    await refreshDevicePasscodeStatus();
  } catch (passcodeCheckError) {
    logger.error('app_shell.passcode_check_failed', { error: passcodeCheckError });
    getSessionState().setPasscodeSet(false);
  }
}

export function startAppLifecycle(options: AppLifecycleOptions): AppLifecycle {
  const { rosterSync, midnightReset, onStartupStatusChange, appStateSource } = options;
  let isStopped = false;
  let startupStatus: AppStartupStatus = 'starting';

  function setStartupStatus(nextStartupStatus: AppStartupStatus): void {
    startupStatus = nextStartupStatus;
    onStartupStatusChange(nextStartupStatus);
  }

  startAppLock({
    appStateSource,
    onReturnedFromBackground: () => {
      void refreshDevicePasscodeStatusOrAssumeNone();
      // Both are safe before startup finished: the sync ignores this until started, and the
      // midnight reset ignores a database that is not open.
      rosterSync.notifyAppForegrounded();
      void midnightReset.runNow();
    },
  });

  const handleAppStateChange = (nextAppState: AppStateStatus) => {
    if (nextAppState === 'background') rosterSync.notifyAppBackgrounded();
  };
  const appStateSubscription = appStateSource
    ? appStateSource.addChangeListener(handleAppStateChange)
    : addReactNativeAppStateListener(handleAppStateChange);

  async function runStartup(): Promise<void> {
    setStartupStatus('starting');
    try {
      await initializeDeviceSession();
    } catch (startupError) {
      if (isStopped) return;
      logger.error('app_shell.startup_failed', { error: startupError });
      setStartupStatus('failed');
      return;
    }
    if (isStopped) return;
    rosterSync.start();
    midnightReset.start();
    setStartupStatus('ready');
  }

  void runStartup();

  return {
    retryStartup() {
      if (isStopped || startupStatus !== 'failed') return;
      void runStartup();
    },
    stop() {
      isStopped = true;
      appStateSubscription.remove();
      stopAppLock();
      rosterSync.stop();
      midnightReset.stop();
    },
  };
}
