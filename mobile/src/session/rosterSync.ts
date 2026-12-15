// Roster sync (plan Decisions "Sync (Q11)", "Wipe/sync race", "Revocation", "Error mapping").
//
// Triggers: launch (start), return to the foreground, network regain (offline → online), every
// 15 min while in the foreground (paused in the background), and manual. Foreground only: iOS gives
// no reliable background schedule.
//
// Single flight: concurrent triggers share the one in-flight run, so they cause one download. Each
// run has its own AbortController, aborted by a wipe (registerDeviceWipeListener) or stop(). The
// session generation is captured at run start and checked before every write; a run that outlived
// its session discards its result and leaves the store alone (the wipe already reset it).
//
// Errors: only NetworkError is retried (bounded, with backoff); a ContractError (bad response
// shape) would fail the same way again. DeviceRevokedError (roster 401/403) is never retried and
// wipes the device as revoked, but only while the run's session generation is still current, so a
// stale run can never wipe a newer session. RequestCancelledError is never retried. Not activated
// (no credentials, or credentials of an activation that has not finished) skips quietly. The 15 s
// timeout lives in HttpApiClient.
//
// Expiry: an expired roster (valid_until <= now) is purged at the start of every run and after
// every failed run. Purging inside the single-flight run means it can never race a fresh
// replaceRoster.
//
// Logs carry only triggers, outcomes and error kinds; never roster content.
import * as Network from 'expo-network';

import type { ApiClient, ApiCredentials, RosterDownload } from '../api/ApiClient';
import { DeviceRevokedError, NetworkError, RequestCancelledError } from '../api/errors';
import { logger } from '../logging/logger';
import { DatabaseNotOpenError, DatabaseWipedError } from '../storage/database';
import { clearRoster, getRosterMeta, replaceRoster } from '../storage/rosterRepository';
import {
  DeviceNotActivatedError,
  getAuthenticationCredentials,
  getCurrentSessionGeneration,
  isSessionGenerationCurrent,
  registerDeviceWipeListener,
  wipeDevice,
} from './deviceSession';
import { getSessionState } from './sessionStore';

export const DEFAULT_PERIODIC_SYNC_INTERVAL_MILLISECONDS = 15 * 60_000;
export const DEFAULT_SYNC_RETRY_COUNT = 2;
export const DEFAULT_SYNC_RETRY_BACKOFF_MILLISECONDS: readonly number[] = [1000, 3000];

export type SyncTrigger = 'launch' | 'foreground' | 'network_regained' | 'periodic' | 'manual';

export type SyncOutcome =
  /** A fresh roster was stored. */
  | 'synced'
  /** No stored credentials: nothing to sync. */
  | 'skipped_not_activated'
  /** The backend rejected the device; it was wiped as revoked. */
  | 'device_revoked'
  /** A wipe happened during the run; its result was thrown away. */
  | 'discarded_stale_session'
  /** stop() aborted the run. */
  | 'cancelled'
  /** Download or storage failed; rosterSyncStatus is 'error'. */
  | 'failed';

/** The slice of expo-network the controller needs; tests pass a fake. */
export interface NetworkStateSource {
  getNetworkStateAsync(): Promise<Network.NetworkState>;
  addNetworkStateListener(listener: (networkState: Network.NetworkState) => void): {
    remove(): void;
  };
}

type TimeoutHandle = ReturnType<typeof setTimeout>;

export interface RosterSyncControllerOptions {
  apiClient: ApiClient;
  now?: () => Date;
  scheduleTimeout?: (callback: () => void, delayMilliseconds: number) => TimeoutHandle;
  cancelTimeout?: (timeoutHandle: TimeoutHandle) => void;
  networkStateSource?: NetworkStateSource;
  periodicIntervalMilliseconds?: number;
  retryCount?: number;
  /** Wait before retry i; the last value repeats if there are more retries than values. */
  retryBackoffMilliseconds?: readonly number[];
}

export interface RosterSyncController {
  /** Launch: subscribes to network changes, starts the periodic timer and syncs. Throws if started. */
  start(): void;
  /** Unsubscribes, stops the timer and aborts an in-flight run. */
  stop(): void;
  /** Runs a sync, or joins the one in flight. Never rejects. */
  syncNow(trigger: SyncTrigger): Promise<SyncOutcome>;
  /** Call on AppState → active: syncs and resumes the periodic timer. */
  notifyAppForegrounded(): void;
  /** Call on AppState → background: pauses the periodic timer. */
  notifyAppBackgrounded(): void;
}

const expoNetworkStateSource: NetworkStateSource = {
  getNetworkStateAsync: () => Network.getNetworkStateAsync(),
  addNetworkStateListener: (listener) => Network.addNetworkStateListener(listener),
};

// isInternetReachable is unknown (undefined) for a moment after a change; trust isConnected then.
function isNetworkStateOnline(networkState: Network.NetworkState): boolean {
  return networkState.isConnected === true && networkState.isInternetReachable !== false;
}

function isRetryableSyncError(error: unknown): boolean {
  return error instanceof NetworkError;
}

function isDatabaseUnavailableError(error: unknown): boolean {
  return error instanceof DatabaseWipedError || error instanceof DatabaseNotOpenError;
}

// Error name only: messages can quote server responses.
function getErrorKind(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

export function createRosterSyncController(
  options: RosterSyncControllerOptions,
): RosterSyncController {
  const {
    apiClient,
    now = () => new Date(),
    scheduleTimeout = (callback, delayMilliseconds) => setTimeout(callback, delayMilliseconds),
    cancelTimeout = (timeoutHandle) => clearTimeout(timeoutHandle),
    networkStateSource = expoNetworkStateSource,
    periodicIntervalMilliseconds = DEFAULT_PERIODIC_SYNC_INTERVAL_MILLISECONDS,
    retryCount = DEFAULT_SYNC_RETRY_COUNT,
    retryBackoffMilliseconds = DEFAULT_SYNC_RETRY_BACKOFF_MILLISECONDS,
  } = options;

  let isStarted = false;
  let isAppInForeground = false;
  let lastKnownIsOnline: boolean | undefined;
  let periodicTimeoutHandle: TimeoutHandle | null = null;
  let networkStateSubscription: { remove(): void } | null = null;
  let inFlightSync: Promise<SyncOutcome> | null = null;
  let inFlightAbortController: AbortController | null = null;

  function waitForRetryBackoff(delayMilliseconds: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new RequestCancelledError('roster'));
        return;
      }
      const handleAbort = () => {
        cancelTimeout(timeoutHandle);
        reject(new RequestCancelledError('roster'));
      };
      const timeoutHandle = scheduleTimeout(() => {
        signal.removeEventListener('abort', handleAbort);
        resolve();
      }, delayMilliseconds);
      signal.addEventListener('abort', handleAbort, { once: true });
    });
  }

  async function downloadRosterWithRetries(
    credentials: ApiCredentials,
    signal: AbortSignal,
  ): Promise<RosterDownload> {
    for (let attemptIndex = 0; ; attemptIndex += 1) {
      try {
        return await apiClient.downloadRoster(credentials, signal);
      } catch (downloadError) {
        if (!isRetryableSyncError(downloadError) || attemptIndex >= retryCount || signal.aborted) {
          throw downloadError;
        }
        logger.info('sync.roster_download_retrying', {
          attemptNumber: attemptIndex + 1,
          error: downloadError,
        });
        const backoffMilliseconds =
          retryBackoffMilliseconds[Math.min(attemptIndex, retryBackoffMilliseconds.length - 1)] ??
          0;
        await waitForRetryBackoff(backoffMilliseconds, signal);
      }
    }
  }

  // Deletes the stored roster once valid_until has passed (an unparsable date counts as passed).
  // Otherwise copies its sync time and expiry into the status, so they show after a relaunch.
  async function purgeExpiredRosterOrRestoreItsStatus(capturedGeneration: number): Promise<void> {
    try {
      const rosterMeta = await getRosterMeta();
      if (rosterMeta === null || !isSessionGenerationCurrent(capturedGeneration)) return;
      if (Date.parse(rosterMeta.validUntil) > now().getTime()) {
        getSessionState().updateRosterSyncStatus({
          lastSyncedAt: rosterMeta.syncedAt,
          rosterValidUntil: rosterMeta.validUntil,
        });
        return;
      }
      await clearRoster();
      if (isSessionGenerationCurrent(capturedGeneration)) {
        getSessionState().updateRosterSyncStatus({ rosterValidUntil: undefined });
      }
      logger.info('sync.expired_roster_purged');
    } catch (purgeError) {
      if (isDatabaseUnavailableError(purgeError)) return;
      logger.error('sync.expired_roster_purge_failed', { error: purgeError });
    }
  }

  async function storeDownloadedRoster(
    rosterDownload: RosterDownload,
    capturedGeneration: number,
  ): Promise<SyncOutcome> {
    const syncedAt = now().toISOString();
    // An empty roster carries no club name: keep the known one so it survives a relaunch.
    const clubName = rosterDownload.entries[0]?.clubName ?? getSessionState().clubName;
    // No await between this check and queueing the write: a wipe that starts later deletes the
    // database after this write in queue order.
    if (!isSessionGenerationCurrent(capturedGeneration)) return 'discarded_stale_session';
    await replaceRoster(rosterDownload.entries, {
      validUntil: rosterDownload.validUntil,
      syncedAt,
      clubName,
    });
    if (!isSessionGenerationCurrent(capturedGeneration)) return 'discarded_stale_session';
    if (clubName !== undefined) getSessionState().setClubName(clubName);
    getSessionState().updateRosterSyncStatus({
      state: 'idle',
      lastSyncedAt: syncedAt,
      rosterValidUntil: rosterDownload.validUntil,
      lastErrorKind: undefined,
    });
    return 'synced';
  }

  async function handleSyncFailure(
    syncError: unknown,
    capturedGeneration: number,
  ): Promise<SyncOutcome> {
    // A wipe during the run (abort, DatabaseWipedError, ...): the wipe owns the store now.
    if (!isSessionGenerationCurrent(capturedGeneration)) return 'discarded_stale_session';
    if (syncError instanceof RequestCancelledError) {
      getSessionState().updateRosterSyncStatus({ state: 'idle' });
      return 'cancelled';
    }
    if (syncError instanceof DeviceRevokedError) {
      // Checked above with no await since: the wipe below can only hit this run's own session.
      logger.warn('sync.device_revoked');
      try {
        await wipeDevice('revoked');
      } catch (wipeError) {
        // The session is signed out in memory regardless; the next launch finishes the wipe.
        logger.error('sync.revocation_wipe_failed', { error: wipeError });
      }
      return 'device_revoked';
    }
    logger.warn('sync.roster_sync_failed', { error: syncError });
    getSessionState().updateRosterSyncStatus({
      state: 'error',
      lastErrorKind: getErrorKind(syncError),
    });
    await purgeExpiredRosterOrRestoreItsStatus(capturedGeneration);
    return 'failed';
  }

  async function runSync(trigger: SyncTrigger): Promise<SyncOutcome> {
    const capturedGeneration = getCurrentSessionGeneration();
    const abortController = new AbortController();
    inFlightAbortController = abortController;
    const unregisterWipeListener = registerDeviceWipeListener(() => abortController.abort());
    try {
      let credentials: ApiCredentials;
      try {
        credentials = await getAuthenticationCredentials();
      } catch (credentialsError) {
        if (credentialsError instanceof DeviceNotActivatedError) return 'skipped_not_activated';
        throw credentialsError;
      }
      if (!isSessionGenerationCurrent(capturedGeneration)) return 'discarded_stale_session';
      // Credentials saved by an activation that has not finished yet: not activated.
      if (getSessionState().activationState !== 'activated') return 'skipped_not_activated';
      logger.info('sync.roster_sync_started', { trigger });
      getSessionState().updateRosterSyncStatus({ state: 'syncing' });
      await purgeExpiredRosterOrRestoreItsStatus(capturedGeneration);
      const rosterDownload = await downloadRosterWithRetries(credentials, abortController.signal);
      const outcome = await storeDownloadedRoster(rosterDownload, capturedGeneration);
      logger.info('sync.roster_sync_finished', { trigger, outcome });
      return outcome;
    } catch (syncError) {
      const outcome = await handleSyncFailure(syncError, capturedGeneration);
      logger.info('sync.roster_sync_finished', { trigger, outcome });
      return outcome;
    } finally {
      unregisterWipeListener();
      if (inFlightAbortController === abortController) inFlightAbortController = null;
    }
  }

  function syncNow(trigger: SyncTrigger): Promise<SyncOutcome> {
    inFlightSync ??= runSync(trigger).finally(() => {
      inFlightSync = null;
    });
    return inFlightSync;
  }

  function cancelPeriodicSync(): void {
    if (periodicTimeoutHandle === null) return;
    cancelTimeout(periodicTimeoutHandle);
    periodicTimeoutHandle = null;
  }

  function schedulePeriodicSync(): void {
    cancelPeriodicSync();
    if (!isStarted || !isAppInForeground) return;
    periodicTimeoutHandle = scheduleTimeout(() => {
      periodicTimeoutHandle = null;
      schedulePeriodicSync();
      void syncNow('periodic');
    }, periodicIntervalMilliseconds);
  }

  function handleNetworkStateChange(networkState: Network.NetworkState): void {
    const isOnline = isNetworkStateOnline(networkState);
    const wasOffline = lastKnownIsOnline === false;
    lastKnownIsOnline = isOnline;
    getSessionState().setOnline(isOnline);
    if (isStarted && isAppInForeground && wasOffline && isOnline) void syncNow('network_regained');
  }

  async function readInitialNetworkState(): Promise<void> {
    try {
      const networkState = await networkStateSource.getNetworkStateAsync();
      // A listener event that arrived first is newer; keep it.
      if (lastKnownIsOnline !== undefined || !isStarted) return;
      lastKnownIsOnline = isNetworkStateOnline(networkState);
      getSessionState().setOnline(lastKnownIsOnline);
    } catch (networkStateError) {
      logger.warn('sync.network_state_unavailable', { error: networkStateError });
    }
  }

  return {
    start() {
      if (isStarted) throw new Error('Roster sync is already started; call stop() first.');
      isStarted = true;
      isAppInForeground = true;
      lastKnownIsOnline = undefined;
      networkStateSubscription =
        networkStateSource.addNetworkStateListener(handleNetworkStateChange);
      void readInitialNetworkState();
      schedulePeriodicSync();
      void syncNow('launch');
    },
    stop() {
      isStarted = false;
      cancelPeriodicSync();
      networkStateSubscription?.remove();
      networkStateSubscription = null;
      inFlightAbortController?.abort();
    },
    syncNow,
    notifyAppForegrounded() {
      if (!isStarted) return;
      isAppInForeground = true;
      schedulePeriodicSync();
      void syncNow('foreground');
    },
    notifyAppBackgrounded() {
      isAppInForeground = false;
      cancelPeriodicSync();
    },
  };
}
