import {
  createInitialSessionState,
  getSessionState,
  resetSessionStoreForTests,
  selectRosterSyncStatus,
} from '../../../src/session/sessionStore';

describe('sessionStore', () => {
  beforeEach(() => {
    resetSessionStoreForTests();
  });

  it('starts unknown, locked, with no credentials or token in state', () => {
    const initialState = getSessionState();

    expect(initialState).toMatchObject({
      activationState: 'unknown',
      isLocked: true,
      isPasscodeSet: 'unknown',
      isOnboardingInProgress: false,
      isPrivacyCoverVisible: false,
      isAuthenticationPromptInProgress: false,
      sessionGeneration: 0,
      rosterSyncStatus: { state: 'idle' },
      // Regression: was false, so the header flashed "Offline" before the first network report.
      isOnline: 'unknown',
    });
    expect(initialState.scannerUuid).toBeUndefined();
    expect(Object.keys(initialState).join(' ')).not.toMatch(/token/i);
  });

  it('merges roster sync status changes', () => {
    getSessionState().updateRosterSyncStatus({
      state: 'idle',
      lastSyncedAt: '2026-12-15T08:00:00.000Z',
      rosterValidUntil: '2026-12-16T08:00:00.000Z',
    });
    getSessionState().updateRosterSyncStatus({ state: 'error', lastErrorKind: 'NetworkError' });

    expect(selectRosterSyncStatus(getSessionState())).toEqual({
      state: 'error',
      lastSyncedAt: '2026-12-15T08:00:00.000Z',
      rosterValidUntil: '2026-12-16T08:00:00.000Z',
      lastErrorKind: 'NetworkError',
    });
  });

  it('applies the simple setters', () => {
    const sessionState = getSessionState();
    sessionState.setLocked(false);
    sessionState.setPasscodeSet(false);
    sessionState.setPrivacyCoverVisible(true);
    sessionState.setAuthenticationPromptInProgress(true);
    sessionState.setClubName('Club A');
    sessionState.setOnline(true);

    expect(getSessionState()).toMatchObject({
      isLocked: false,
      isPasscodeSet: false,
      isPrivacyCoverVisible: true,
      isAuthenticationPromptInProgress: true,
      clubName: 'Club A',
      isOnline: true,
    });
  });

  it('reset restores the launch state and keeps the actions', () => {
    getSessionState().setLocked(false);

    resetSessionStoreForTests();

    expect(getSessionState()).toMatchObject(createInitialSessionState());
    expect(typeof getSessionState().setLocked).toBe('function');
  });
});
