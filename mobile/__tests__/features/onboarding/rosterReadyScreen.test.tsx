import { act, fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import RosterReadyScreen from '../../../app/(onboarding)/roster-ready';
import type { SyncOutcome } from '../../../src/session/rosterSync';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { cameraMock } from '../../../test-support/cameraMock';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

const mockRosterSync = { syncNow: jest.fn<Promise<SyncOutcome>, [string]>() };
jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useRosterSync: () => mockRosterSync,
}));

// Jest pins TZ to Europe/London; December is GMT, so these UTC times read the same locally.
const SYNCED_AT = '2026-12-16T09:40:00.000Z';
const VALID_UNTIL = '2026-12-17T00:00:00.000Z';

function simulateSuccessfulSync(): Promise<SyncOutcome> {
  sessionStore.setState({
    clubName: 'Synthetic Valley Club',
    rosterSyncStatus: { state: 'idle', lastSyncedAt: SYNCED_AT, rosterValidUntil: VALID_UNTIL },
  });
  return Promise.resolve('synced');
}

// Only Date is faked: the screen words dates as Today/Tomorrow/"17 Dec" relative to the real clock.
const PINNED_NOW = new Date('2026-12-15T12:00:00.000Z');
const EVERYTHING_EXCEPT_DATE = [
  'hrtime',
  'nextTick',
  'performance',
  'queueMicrotask',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'cancelIdleCallback',
  'setImmediate',
  'clearImmediate',
  'setInterval',
  'clearInterval',
  'setTimeout',
  'clearTimeout',
] as const;

beforeEach(() => {
  jest.useFakeTimers({ now: PINNED_NOW, doNotFake: [...EVERYTHING_EXCEPT_DATE] });
  jest.clearAllMocks();
  hydrateAppSettingsFromStorage();
  resetSessionStoreForTests();
  sessionStore.setState({
    activationState: 'activated',
    isOnboardingInProgress: true,
    isLocked: false,
  });
  mockRosterSync.syncNow.mockImplementation(simulateSuccessfulSync);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('Roster ready screen', () => {
  it.each(COLOR_SCHEMES)('downloads the roster once with a manual sync in %s', async (scheme) => {
    await renderWithTheme(<RosterReadyScreen />, scheme);

    expect(mockRosterSync.syncNow).toHaveBeenCalledTimes(1);
    expect(mockRosterSync.syncNow).toHaveBeenCalledWith('manual');
    expect(screen.getByRole('header', { name: 'Roster ready' })).toBeOnTheScreen();
    expect(screen.getByText('Synthetic Valley Club')).toBeOnTheScreen();
    expect(screen.getByLabelText('Last sync, 09:40')).toBeOnTheScreen();
    expect(screen.getByLabelText('Offline until, 17 Dec, 00:00')).toBeOnTheScreen();
  });

  it('shows progress and no way forward while the first sync runs', async () => {
    mockRosterSync.syncNow.mockImplementation(() => new Promise<SyncOutcome>(() => undefined));
    await renderWithTheme(<RosterReadyScreen />, 'light');

    expect(screen.getByRole('header', { name: 'Downloading roster' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Start scanning' })).toBeNull();
  });

  it('ends the onboarding with Start scanning after a successful sync', async () => {
    await renderWithTheme(<RosterReadyScreen />, 'light');
    expect(getSessionState().isOnboardingInProgress).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Start scanning' }));
    expect(getSessionState().isOnboardingInProgress).toBe(false);
  });

  it.each<SyncOutcome>(['failed', 'cancelled', 'discarded_stale_session'])(
    'offers Retry after a %s sync, and a retry that succeeds unlocks Start scanning',
    async (failedOutcome) => {
      mockRosterSync.syncNow.mockResolvedValueOnce(failedOutcome);
      await renderWithTheme(<RosterReadyScreen />, 'light');

      expect(screen.getByRole('header', { name: 'Roster not downloaded' })).toBeOnTheScreen();
      expect(screen.getByRole('alert')).toHaveAccessibleName(
        "Couldn't download the roster. Check your connection and try again.",
      );
      expect(screen.queryByRole('button', { name: 'Start scanning' })).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
      expect(mockRosterSync.syncNow).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('header', { name: 'Roster ready' })).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Start scanning' }));
      expect(getSessionState().isOnboardingInProgress).toBe(false);
    },
  );

  it('lets the user continue without a roster explicitly, and still retry', async () => {
    mockRosterSync.syncNow.mockResolvedValue('failed');
    await renderWithTheme(<RosterReadyScreen />, 'light');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Continue anyway (online lookups only)' }),
    );
    expect(
      screen.getByText(
        'No offline roster yet. Scans need a connection until the roster downloads.',
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry download' }));
    expect(mockRosterSync.syncNow).toHaveBeenCalledTimes(2);

    await fireEvent.press(screen.getByRole('button', { name: 'Start scanning' }));
    expect(getSessionState().isOnboardingInProgress).toBe(false);
  });

  describe('camera permission', () => {
    it('confirms access when already granted', async () => {
      await renderWithTheme(<RosterReadyScreen />, 'light');
      expect(screen.getByText('Camera access is on.')).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Open Settings' })).toBeNull();
    });

    it('explains and requests access when not yet asked', async () => {
      cameraMock.setPermission({
        current: cameraMock.buildPermissionResponse('undetermined'),
        afterRequest: cameraMock.buildPermissionResponse('granted'),
      });
      await renderWithTheme(<RosterReadyScreen />, 'light');
      expect(screen.getByText(/Allow camera access to scan rider tags/)).toBeOnTheScreen();

      await fireEvent.press(screen.getByRole('button', { name: 'Allow camera access' }));
      expect(screen.getByText('Camera access is on.')).toBeOnTheScreen();
    });

    it('offers Open Settings when access was denied', async () => {
      const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
      cameraMock.setPermission({
        current: cameraMock.buildPermissionResponse('undetermined'),
        afterRequest: cameraMock.buildPermissionResponse('denied'),
      });
      await renderWithTheme(<RosterReadyScreen />, 'light');
      await fireEvent.press(screen.getByRole('button', { name: 'Allow camera access' }));

      expect(screen.getByRole('alert')).toHaveAccessibleName(
        'Camera access is turned off. Turn it on in Settings to scan rider tags.',
      );
      await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
      expect(openSettingsSpy).toHaveBeenCalledTimes(1);
      // A denied camera never blocks finishing the onboarding; the Scan tab explains it again.
      expect(screen.getByRole('button', { name: 'Start scanning' })).toBeEnabled();
      openSettingsSpy.mockRestore();
    });

    it('renders cleanly while the permission is still loading (no camera, e.g. the Simulator)', async () => {
      cameraMock.setPermission({ current: null });
      await renderWithTheme(<RosterReadyScreen />, 'light');
      expect(screen.queryByText(/camera/i)).toBeNull();
      expect(screen.getByRole('button', { name: 'Start scanning' })).toBeOnTheScreen();
    });
  });

  it('does not update after unmount when the sync finishes late', async () => {
    let resolveSync: (outcome: SyncOutcome) => void = () => undefined;
    mockRosterSync.syncNow.mockImplementation(
      () =>
        new Promise<SyncOutcome>((resolve) => {
          resolveSync = resolve;
        }),
    );
    const { unmount } = await renderWithTheme(<RosterReadyScreen />, 'light');
    await act(async () => unmount());
    await act(async () => resolveSync('synced'));
    expect(getSessionState().isOnboardingInProgress).toBe(true);
  });
});
