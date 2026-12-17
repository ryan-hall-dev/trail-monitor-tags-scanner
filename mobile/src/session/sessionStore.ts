// The in-memory session state for all of plan task 3.2 (device session, lock, roster sync). One
// zustand vanilla store, so services (deviceSession, lockController, rosterSync) read and write it
// without React, and screens subscribe through useSessionStore(selector).
//
// The authentication token is deliberately NOT in this store: it stays in SecureStore and is read
// on demand with getAuthenticationCredentials() (deviceSession.ts). Store state is easy to leak
// (React DevTools, debug dumps, error reporters, accidental logging of a snapshot), and nothing in
// the UI needs the token. The scanner UUID is kept because Settings shows it (Registration group).
//
// Nothing here is persisted. Activation is re-derived from SecureStore at every launch by
// initializeDeviceSession(); the lock starts locked (cold start always requires unlock, Q9).
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type ActivationState = 'unknown' | 'not_activated' | 'activated' | 'revoked';

export type RosterSyncState = 'idle' | 'syncing' | 'error';

export interface RosterSyncStatus {
  state: RosterSyncState;
  /** ISO instant of the last successful roster download. */
  lastSyncedAt?: string;
  /** ISO instant after which the stored roster must not be used. */
  rosterValidUntil?: string;
  /** Error class name or code of the last failed sync (never a message: messages can hold PII). */
  lastErrorKind?: string;
}

export interface SessionState {
  activationState: ActivationState;
  /** Present only while activated. The token is never kept here (see file header). */
  scannerUuid?: string;
  /** From the roster (the activate response carries no club). */
  clubName?: string;
  /**
   * True from a successful activateDevice() until the onboarding flow calls completeOnboarding(),
   * so the root gate keeps the onboarding screens (club confirmation, first authentication, first
   * sync) mounted after credentials exist. Not persisted: after a relaunch the device goes
   * straight to lock → tabs.
   */
  isOnboardingInProgress: boolean;
  isLocked: boolean;
  /** 'unknown' until reauth.refreshDevicePasscodeStatus() has run. */
  isPasscodeSet: boolean | 'unknown';
  isPrivacyCoverVisible: boolean;
  /** True while the app's own Face ID / passcode prompt is showing (its `inactive` is ignored). */
  isAuthenticationPromptInProgress: boolean;
  /** Bumped by every wipe. Async work captures it first and discards its writes if it changed. */
  sessionGeneration: number;
  rosterSyncStatus: RosterSyncStatus;
  /**
   * 'unknown' until rosterSync reports the first network state, so the header never flashes
   * "Offline" at launch. Compare with `=== true` / `=== false`: 'unknown' is truthy.
   */
  isOnline: boolean | 'unknown';
}

export interface SessionActions {
  completeOnboarding(): void;
  setLocked(isLocked: boolean): void;
  setPasscodeSet(isPasscodeSet: boolean): void;
  setPrivacyCoverVisible(isPrivacyCoverVisible: boolean): void;
  setAuthenticationPromptInProgress(isAuthenticationPromptInProgress: boolean): void;
  setClubName(clubName: string | undefined): void;
  /** Merges into the current status, e.g. `{ state: 'syncing' }` keeps lastSyncedAt. */
  updateRosterSyncStatus(statusChanges: Partial<RosterSyncStatus>): void;
  setOnline(isOnline: boolean): void;
}

export type SessionStoreState = SessionState & SessionActions;

export const INITIAL_ROSTER_SYNC_STATUS: Readonly<RosterSyncStatus> = { state: 'idle' };

export function createInitialSessionState(): SessionState {
  return {
    activationState: 'unknown',
    scannerUuid: undefined,
    clubName: undefined,
    isOnboardingInProgress: false,
    isLocked: true,
    isPasscodeSet: 'unknown',
    isPrivacyCoverVisible: false,
    isAuthenticationPromptInProgress: false,
    sessionGeneration: 0,
    rosterSyncStatus: { ...INITIAL_ROSTER_SYNC_STATUS },
    isOnline: 'unknown',
  };
}

export const sessionStore = createStore<SessionStoreState>()((setState) => ({
  ...createInitialSessionState(),
  completeOnboarding: () => setState({ isOnboardingInProgress: false }),
  setLocked: (isLocked) => setState({ isLocked }),
  setPasscodeSet: (isPasscodeSet) => setState({ isPasscodeSet }),
  setPrivacyCoverVisible: (isPrivacyCoverVisible) => setState({ isPrivacyCoverVisible }),
  setAuthenticationPromptInProgress: (isAuthenticationPromptInProgress) =>
    setState({ isAuthenticationPromptInProgress }),
  setClubName: (clubName) => setState({ clubName }),
  updateRosterSyncStatus: (statusChanges) =>
    setState((state) => ({ rosterSyncStatus: { ...state.rosterSyncStatus, ...statusChanges } })),
  setOnline: (isOnline) => setState({ isOnline }),
}));

/** React binding. Pass a selector that returns a primitive or a stable reference. */
export function useSessionStore<Selected>(selector: (state: SessionStoreState) => Selected) {
  return useStore(sessionStore, selector);
}

export function getSessionState(): SessionStoreState {
  return sessionStore.getState();
}

/** Test-only: back to the launch state (actions are kept). Throws outside Jest. */
export function resetSessionStoreForTests(): void {
  if (process.env.JEST_WORKER_ID === undefined) {
    throw new Error('resetSessionStoreForTests() may only run under Jest.');
  }
  sessionStore.setState(createInitialSessionState());
}

export const selectActivationState = (state: SessionState) => state.activationState;
export const selectIsActivated = (state: SessionState) => state.activationState === 'activated';
export const selectScannerUuid = (state: SessionState) => state.scannerUuid;
export const selectClubName = (state: SessionState) => state.clubName;
export const selectIsLocked = (state: SessionState) => state.isLocked;
export const selectIsPasscodeSet = (state: SessionState) => state.isPasscodeSet;
export const selectIsPrivacyCoverVisible = (state: SessionState) => state.isPrivacyCoverVisible;
export const selectIsAuthenticationPromptInProgress = (state: SessionState) =>
  state.isAuthenticationPromptInProgress;
export const selectSessionGeneration = (state: SessionState) => state.sessionGeneration;
export const selectRosterSyncStatus = (state: SessionState) => state.rosterSyncStatus;
export const selectIsOnline = (state: SessionState) => state.isOnline;
