// The device's activation lifecycle: startup (reinstall check, interrupted-wipe recovery, opening
// the encrypted database), activation, credentials for authenticated calls, and the wipe used by
// revocation and deactivation (plan Decisions "Wipe/sync race", "Revocation", "Deactivation",
// "Activation"). Results land in sessionStore; the token itself never does.
//
// Wipe order (each step is safe to repeat, and a crash between steps is finished at next launch):
// 1. bump sessionGeneration, so in-flight async work discards its writes;
// 2. notify wipe listeners (rosterSync aborts its AbortController);
// 3. persist (or clear) the revoked-notice flag, then delete the credentials (token + UUID);
// 4. close the database, delete its file, then the key (deleteDatabaseAndKey). Step 4 runs even
//    when step 3 failed, so a stuck Keychain delete never leaves the readable database behind.
// Credentials go before the database on purpose: if the app dies after step 3, the next launch sees
// "key without token" and finishes the wipe. The flag goes first so a revoked device still shows
// Access Revoked after a relaunch (until the user acknowledges it or activates again). The reverse order would leave valid-looking
// credentials and the device would silently come back as activated with an empty database.
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import type { ApiClient, DevicePlatform } from '../api/ApiClient';
import { logger } from '../logging/logger';
import { deleteDatabaseAndKey, openEncryptedDatabase } from '../storage/database';
import { getRosterMeta } from '../storage/rosterRepository';
import {
  deleteDeviceCredentials,
  hasDatabaseKey,
  loadDeviceCredentials,
  saveDeviceCredentials,
  type DeviceCredentials,
} from '../storage/secureCredentials';
import {
  detectReinstallAndClearKeychain,
  isRevokedNoticePending,
  setRevokedNoticePending,
} from '../storage/settingsStorage';
import { refreshDevicePasscodeStatus } from './reauth';
import {
  INITIAL_ROSTER_SYNC_STATUS,
  sessionStore,
  type ActivationState,
  type SessionState,
} from './sessionStore';

export type DeviceWipeReason = 'revoked' | 'deactivated';

export type DeviceWipeListener = (wipeReason: DeviceWipeReason) => void;

export const FALLBACK_DEVICE_NAME = 'iPhone';

/** An authenticated call was attempted without stored credentials. A caller bug or a wipe race. */
export class DeviceNotActivatedError extends Error {
  name = 'DeviceNotActivatedError';
  constructor() {
    super('This device has no stored credentials. Activate it first.');
  }
}

/** activateDevice() was called while the device is already activated. A caller bug. */
export class DeviceAlreadyActivatedError extends Error {
  name = 'DeviceAlreadyActivatedError';
  constructor() {
    super('This device is already activated. Deactivate it before activating again.');
  }
}

const deviceWipeListeners = new Set<DeviceWipeListener>();
let inFlightInitialization: Promise<ActivationState> | null = null;
let inFlightWipe: Promise<void> | null = null;

// Everything a wipe or a fresh activation resets. Lock starts locked: a new session needs unlock.
function createSignedOutSessionFields(): Partial<SessionState> {
  return {
    scannerUuid: undefined,
    clubName: undefined,
    isOnboardingInProgress: false,
    isLocked: true,
    rosterSyncStatus: { ...INITIAL_ROSTER_SYNC_STATUS },
  };
}

// Credentials gone but a DB key left behind means a wipe (or a half-written activation) was
// interrupted: finish it. A leftover half of the credential pair is removed too. A DB file without
// a key needs nothing here: openEncryptedDatabase() deletes it before creating a new key.
async function finishInterruptedWipe(): Promise<void> {
  if (!(await hasDatabaseKey())) return;
  logger.warn('session.interrupted_wipe_finished');
  await deleteCredentialsThenDatabaseAndKey();
}

// Credentials first (see the module header), but the database step always runs. Rejects with the
// first error; a second one is only logged.
async function deleteCredentialsThenDatabaseAndKey(): Promise<void> {
  let credentialsDeletionError: unknown;
  let didCredentialsDeletionFail = false;
  try {
    await deleteDeviceCredentials();
  } catch (deletionError) {
    didCredentialsDeletionFail = true;
    credentialsDeletionError = deletionError;
  }
  try {
    await deleteDatabaseAndKey();
  } catch (databaseDeletionError) {
    if (!didCredentialsDeletionFail) throw databaseDeletionError;
    logger.error('session.database_deletion_failed', { error: databaseDeletionError });
  }
  if (didCredentialsDeletionFail) throw credentialsDeletionError;
}

// Fail closed: an unknown passcode status would keep the root gate loading forever, while
// "no passcode" routes to the passcode screen, which re-checks.
async function refreshDevicePasscodeStatusOrAssumeNone(): Promise<void> {
  try {
    await refreshDevicePasscodeStatus();
  } catch (passcodeCheckError) {
    logger.error('session.passcode_check_failed', { error: passcodeCheckError });
    sessionStore.getState().setPasscodeSet(false);
  }
}

// A pending revoked notice with credentials still stored means a revocation wipe failed at the
// credentials step (activateDevice clears the flag, so a re-activated device never has both).
// Finish it and stay revoked even if it fails again: never come back activated on an empty database.
async function finishFailedRevocationWipe(): Promise<void> {
  logger.warn('session.failed_revocation_wipe_finished');
  try {
    await deleteCredentialsThenDatabaseAndKey();
  } catch (wipeError) {
    logger.error('session.failed_revocation_wipe_retry_failed', { error: wipeError });
  }
  sessionStore.setState({ activationState: 'revoked', ...createSignedOutSessionFields() });
}

async function runDeviceSessionInitialization(): Promise<ActivationState> {
  await detectReinstallAndClearKeychain();
  const storedCredentials = await loadDeviceCredentials();
  if (storedCredentials !== null && isRevokedNoticePending()) {
    await finishFailedRevocationWipe();
  } else if (storedCredentials === null) {
    await finishInterruptedWipe();
    sessionStore.setState({
      activationState: isRevokedNoticePending() ? 'revoked' : 'not_activated',
      ...createSignedOutSessionFields(),
    });
  } else {
    await openEncryptedDatabase();
    const rosterMeta = await getRosterMeta();
    sessionStore.setState({
      activationState: 'activated',
      scannerUuid: storedCredentials.scannerUuid,
      clubName: rosterMeta?.clubName,
      isOnboardingInProgress: false,
    });
  }
  await refreshDevicePasscodeStatusOrAssumeNone();
  return sessionStore.getState().activationState;
}

/**
 * Run once at app startup, before any screen reads the session. Order matters: the reinstall
 * check can delete the database and Keychain items, so credentials are read only after it, and the
 * database is opened (explicitly; it never opens lazily) only when credentials exist. Concurrent
 * calls share one run. Rejects (fail fast) if storage cannot be opened, e.g. no SQLCipher.
 */
export function initializeDeviceSession(): Promise<ActivationState> {
  inFlightInitialization ??= runDeviceSessionInitialization().finally(() => {
    inFlightInitialization = null;
  });
  return inFlightInitialization;
}

function getDevicePlatform(): DevicePlatform {
  if (Platform.OS === 'ios' || Platform.OS === 'android') return Platform.OS;
  throw new Error(`Activation is not supported on platform "${Platform.OS}".`);
}

function getDeviceName(): string {
  // modelName (e.g. "iPhone 15") not deviceName: the user-given name can be personal
  // ("Ryan's iPhone"), and that PII must not leave the phone.
  const modelName = Device.modelName?.trim();
  return modelName ? modelName : FALLBACK_DEVICE_NAME;
}

export function normalizeActivationCode(activationCode: string): string {
  return activationCode.trim().toUpperCase();
}

/**
 * Exchanges an activation code for credentials, deletes any database and key a failed earlier wipe
 * left behind, stores the credentials, opens a fresh encrypted database (new key) and marks the
 * session activated with onboarding in progress, under a new session generation. Activation errors
 * from the API (ActivationCodeRejectedError, ActivationRateLimitedError, NetworkError, ...)
 * propagate unchanged and never wipe anything: nothing is written before the API call succeeds.
 * If the database cannot be opened, the credentials, database and key are deleted again and the
 * error propagates; the activation state is left as it was.
 */
export async function activateDevice(
  activationCode: string,
  apiClient: ApiClient,
  signal?: AbortSignal,
): Promise<void> {
  const currentActivationState = sessionStore.getState().activationState;
  if (currentActivationState === 'activated') throw new DeviceAlreadyActivatedError();
  if (currentActivationState === 'unknown') {
    throw new Error('initializeDeviceSession() must finish before activateDevice().');
  }
  const normalizedActivationCode = normalizeActivationCode(activationCode);
  if (normalizedActivationCode === '') throw new Error('The activation code is empty.');

  const deviceActivation = await apiClient.activateDevice(
    {
      activationCode: normalizedActivationCode,
      deviceName: getDeviceName(),
      platform: getDevicePlatform(),
    },
    signal,
  );
  // Never reopen a previous session's data (an interrupted wipe can leave its database and key).
  await deleteDatabaseAndKey();
  await saveDeviceCredentials(deviceActivation);
  try {
    await openEncryptedDatabase();
  } catch (openError) {
    logger.error('session.activation_database_open_failed', { error: openError });
    try {
      await deleteCredentialsThenDatabaseAndKey();
    } catch (cleanupError) {
      // The next launch sees "key without token" (or nothing) and finishes the cleanup.
      logger.error('session.activation_cleanup_failed', { error: cleanupError });
    }
    throw openError;
  }
  setRevokedNoticePending(false);
  sessionStore.setState((state) => ({
    activationState: 'activated',
    ...createSignedOutSessionFields(),
    scannerUuid: deviceActivation.scannerUuid,
    clubName: deviceActivation.clubName,
    isOnboardingInProgress: true,
    // Work started before this activation (a sync that read the new credentials early) is stale.
    sessionGeneration: state.sessionGeneration + 1,
  }));
  logger.info('session.device_activated');
}

/**
 * The Access Revoked screen's "Activate again": forgets the persisted revoked notice and moves the
 * session to not_activated, so the root gate shows onboarding. No-op unless currently revoked.
 */
export function acknowledgeRevokedNotice(): void {
  if (sessionStore.getState().activationState !== 'revoked') return;
  setRevokedNoticePending(false);
  sessionStore.setState({ activationState: 'not_activated' });
}

/** Reads the credentials from SecureStore for one authenticated API call. Never cache them. */
export async function getAuthenticationCredentials(): Promise<DeviceCredentials> {
  const storedCredentials = await loadDeviceCredentials();
  if (storedCredentials === null) throw new DeviceNotActivatedError();
  return storedCredentials;
}

/**
 * Registers a listener that runs synchronously at the start of every wipe, after the session
 * generation was bumped and before any storage is deleted (rosterSync aborts its run here).
 * Returns the unregister function. A throwing listener is logged and never stops the wipe.
 */
export function registerDeviceWipeListener(listener: DeviceWipeListener): () => void {
  deviceWipeListeners.add(listener);
  return () => {
    deviceWipeListeners.delete(listener);
  };
}

function notifyDeviceWipeListeners(wipeReason: DeviceWipeReason): void {
  for (const listener of [...deviceWipeListeners]) {
    try {
      listener(wipeReason);
    } catch (listenerError) {
      logger.error('session.wipe_listener_failed', { error: listenerError });
    }
  }
}

async function runDeviceWipe(wipeReason: DeviceWipeReason): Promise<void> {
  // Synchronous, before the first await: nothing can observe the old generation after this call.
  sessionStore.setState((state) => ({ sessionGeneration: state.sessionGeneration + 1 }));
  notifyDeviceWipeListeners(wipeReason);
  try {
    setRevokedNoticePending(wipeReason === 'revoked');
    await deleteCredentialsThenDatabaseAndKey();
    logger.info('session.device_wiped', { wipeReason });
  } catch (wipeError) {
    // The in-memory session is still signed out below; the next launch finishes the wipe.
    logger.error('session.device_wipe_failed', { wipeReason, error: wipeError });
    throw wipeError;
  } finally {
    sessionStore.setState({
      activationState: wipeReason === 'revoked' ? 'revoked' : 'not_activated',
      ...createSignedOutSessionFields(),
    });
  }
}

/**
 * Wipes the token, UUID, database and key ('revoked': the backend rejected the device, shows
 * Access Revoked; 'deactivated': the user deactivated after re-authentication, shows onboarding).
 * A wipe requested while one is running joins it (the first reason wins). Rejects if a storage
 * step failed; the session is signed out in memory regardless.
 */
export function wipeDevice(wipeReason: DeviceWipeReason): Promise<void> {
  inFlightWipe ??= runDeviceWipe(wipeReason).finally(() => {
    inFlightWipe = null;
  });
  return inFlightWipe;
}

export function getCurrentSessionGeneration(): number {
  return sessionStore.getState().sessionGeneration;
}

/** Capture getCurrentSessionGeneration() before async work; check this before every write. */
export function isSessionGenerationCurrent(capturedSessionGeneration: number): boolean {
  return capturedSessionGeneration === getCurrentSessionGeneration();
}

/** Test-only: forgets listeners and in-flight runs. Throws outside Jest. */
export function resetDeviceSessionForTests(): void {
  if (process.env.JEST_WORKER_ID === undefined) {
    throw new Error('resetDeviceSessionForTests() may only run under Jest.');
  }
  deviceWipeListeners.clear();
  inFlightInitialization = null;
  inFlightWipe = null;
}
