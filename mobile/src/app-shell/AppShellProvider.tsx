// Owns the app-wide services (one roster sync controller, one midnight reset) and runs the app
// lifecycle (appLifecycle.ts) for as long as it is mounted. Screens reach them through hooks:
// - useRosterSync(): e.g. the Settings "Sync now" and the onboarding first sync, `syncNow('manual')`;
// - useMidnightResetSubscription(listener): e.g. History reloads after the midnight clear;
// - useAppStartup(): the root layout's startup status and retry.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import type { ApiClient } from '../api/ApiClient';
import { getSharedApiClient } from '../api/createApiClient';
import { createMidnightReset, type MidnightReset } from '../session/midnightReset';
import { createRosterSyncController, type RosterSyncController } from '../session/rosterSync';
import type { AppStateSource } from '../session/lockController';
import { startAppLifecycle, type AppLifecycle, type AppStartupStatus } from './appLifecycle';

// Resolves the shared client on each call instead of at startup: a build without an API base URL
// still boots to onboarding, and the configuration error surfaces at the first API call (the
// activation) rather than crashing the launch. Not activated, the sync never calls the API.
export const lazySharedApiClient: ApiClient = {
  activateDevice: (request, signal) => getSharedApiClient().activateDevice(request, signal),
  lookupTag: (request, credentials, signal) =>
    getSharedApiClient().lookupTag(request, credentials, signal),
  downloadRoster: (credentials, signal) => getSharedApiClient().downloadRoster(credentials, signal),
  reportTag: (request, credentials, signal) =>
    getSharedApiClient().reportTag(request, credentials, signal),
};

type MidnightResetListener = () => void;

interface AppShellServices {
  rosterSync: RosterSyncController;
  midnightReset: MidnightReset;
  midnightResetListeners: Set<MidnightResetListener>;
}

interface AppShellContextValue extends AppShellServices {
  startupStatus: AppStartupStatus;
  retryStartup: () => void;
}

const AppShellContext = createContext<AppShellContextValue | null>(null);

function createAppShellServices(): AppShellServices {
  const midnightResetListeners = new Set<MidnightResetListener>();
  return {
    rosterSync: createRosterSyncController({ apiClient: lazySharedApiClient }),
    midnightReset: createMidnightReset({
      onHistoryCleared: () => {
        for (const listener of [...midnightResetListeners]) listener();
      },
    }),
    midnightResetListeners,
  };
}

export interface AppShellProviderProps {
  children: ReactNode;
  /** Tests only. */
  appStateSource?: AppStateSource;
}

export function AppShellProvider({ children, appStateSource }: AppShellProviderProps) {
  const [services] = useState(createAppShellServices);
  const [startupStatus, setStartupStatus] = useState<AppStartupStatus>('starting');
  const appLifecycleRef = useRef<AppLifecycle | null>(null);

  useEffect(() => {
    const appLifecycle = startAppLifecycle({
      rosterSync: services.rosterSync,
      midnightReset: services.midnightReset,
      onStartupStatusChange: setStartupStatus,
      appStateSource,
    });
    appLifecycleRef.current = appLifecycle;
    return () => {
      appLifecycle.stop();
      appLifecycleRef.current = null;
    };
  }, [services, appStateSource]);

  const contextValue: AppShellContextValue = {
    ...services,
    startupStatus,
    retryStartup: () => appLifecycleRef.current?.retryStartup(),
  };
  return <AppShellContext.Provider value={contextValue}>{children}</AppShellContext.Provider>;
}

function useAppShellContext(hookName: string): AppShellContextValue {
  const appShellContext = useContext(AppShellContext);
  if (appShellContext === null) {
    throw new Error(`${hookName}() must be used inside <AppShellProvider>.`);
  }
  return appShellContext;
}

/** The app's one roster sync controller, e.g. `useRosterSync().syncNow('manual')`. */
export function useRosterSync(): RosterSyncController {
  return useAppShellContext('useRosterSync').rosterSync;
}

/**
 * Calls `onHistoryCleared` after each midnight clear of the scan history (on the timer and on
 * return to the foreground), e.g. to reload today's list and stats. The latest listener is used.
 */
export function useMidnightResetSubscription(onHistoryCleared: () => void): void {
  const { midnightResetListeners } = useAppShellContext('useMidnightResetSubscription');
  const latestListenerRef = useRef(onHistoryCleared);
  useEffect(() => {
    latestListenerRef.current = onHistoryCleared;
  });
  useEffect(() => {
    const listener = () => latestListenerRef.current();
    midnightResetListeners.add(listener);
    return () => {
      midnightResetListeners.delete(listener);
    };
  }, [midnightResetListeners]);
}

/** Startup status for the root layout ('failed' shows a retry). */
export function useAppStartup(): { startupStatus: AppStartupStatus; retryStartup: () => void } {
  const { startupStatus, retryStartup } = useAppShellContext('useAppStartup');
  return { startupStatus, retryStartup };
}
