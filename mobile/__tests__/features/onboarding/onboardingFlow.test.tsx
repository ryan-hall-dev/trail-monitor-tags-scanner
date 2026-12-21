// The whole onboarding through expo-router: code → activated (first unlock via the real app lock)
// → roster ready → Start scanning. Real deviceSession, appLock and storage fakes; the API client and
// the roster sync controller are stubs. The activation code is synthetic.
import { Stack } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ActivateScreen from '../../../app/(onboarding)/activate';
import ActivatedScreen from '../../../app/(onboarding)/activated';
import RosterReadyScreen from '../../../app/(onboarding)/roster-ready';
import type { ApiClient } from '../../../src/api/ApiClient';
import { getSharedApiClient } from '../../../src/api/createApiClient';
import type { SyncOutcome } from '../../../src/session/rosterSync';
import type { AppStateSource } from '../../../src/session/lockController';
import { startAppLock, stopAppLock } from '../../../src/session/appLock';
import { resetDeviceSessionForTests } from '../../../src/session/deviceSession';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';
import { localAuthenticationMock } from '../../../test-support/localAuthenticationMock';
import { TEST_SAFE_AREA_METRICS } from '../../components/renderWithTheme';

jest.mock('expo-device', () => ({ __esModule: true, deviceName: 'Marshal iPhone' }));
jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));
const mockRosterSync = { syncNow: jest.fn<Promise<SyncOutcome>, [string]>() };
jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useRosterSync: () => mockRosterSync,
}));

const stubApiClient: ApiClient = {
  activateDevice: jest.fn(async () => ({
    scannerUuid: '00000000-0000-4000-8000-0000000000bb',
    authenticationToken: 'synthetic-device-credential',
  })),
  lookupTag: jest.fn(async () => {
    throw new Error('not used');
  }),
  downloadRoster: jest.fn(async () => {
    throw new Error('not used');
  }),
  reportTag: jest.fn(async () => {
    throw new Error('not used');
  }),
};

const foregroundAppStateSource: AppStateSource = {
  getCurrentState: () => 'active',
  addChangeListener: () => ({ remove: () => undefined }),
};

function TestRootLayout() {
  return (
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const ONBOARDING_ROUTES = {
  _layout: TestRootLayout,
  '(onboarding)/activate': ActivateScreen,
  '(onboarding)/activated': ActivatedScreen,
  '(onboarding)/roster-ready': RosterReadyScreen,
};

const recordedSteps: string[] = [];
let unsubscribeFromSessionStore: () => void = () => undefined;

beforeEach(() => {
  jest.clearAllMocks();
  hydrateAppSettingsFromStorage();
  resetSessionStoreForTests();
  resetDeviceSessionForTests();
  sessionStore.setState({ activationState: 'not_activated', isPasscodeSet: true });
  jest.mocked(getSharedApiClient).mockReturnValue(stubApiClient);
  startAppLock({ appStateSource: foregroundAppStateSource });

  recordedSteps.length = 0;
  unsubscribeFromSessionStore = sessionStore.subscribe((state, previousState) => {
    if (state.activationState === 'activated' && previousState.activationState !== 'activated') {
      recordedSteps.push('activated');
    }
    if (!state.isLocked && previousState.isLocked) recordedSteps.push('unlocked');
    if (!state.isOnboardingInProgress && previousState.isOnboardingInProgress) {
      recordedSteps.push('onboarding_completed');
    }
  });
  mockRosterSync.syncNow.mockImplementation(async () => {
    recordedSteps.push('roster_synced');
    sessionStore.setState({
      clubName: 'Synthetic Valley Club',
      rosterSyncStatus: { state: 'idle', lastSyncedAt: '2026-12-16T09:40:00.000Z' },
    });
    return 'synced';
  });
});

afterEach(() => {
  unsubscribeFromSessionStore();
  stopAppLock();
});

it('activates, unlocks, downloads the roster and ends the onboarding last', async () => {
  await renderRouter(ONBOARDING_ROUTES, { initialUrl: '/activate' });
  expect(screen.getByRole('header', { name: 'Activate this device' })).toBeOnTheScreen();

  await fireEvent.changeText(screen.getByLabelText('Activation code'), ' test-code-1 ');
  await fireEvent.press(screen.getByRole('button', { name: 'Activate' }));

  expect(screen).toHavePathname('/activated');
  expect(screen.getByRole('header', { name: 'Device activated' })).toBeOnTheScreen();
  expect(getSessionState()).toMatchObject({ isLocked: true, isOnboardingInProgress: true });

  await fireEvent.press(screen.getByRole('button', { name: 'Unlock and continue' }));

  expect(localAuthenticationMock.getAuthenticateAsyncCalls()).toEqual([
    expect.objectContaining({ promptMessage: 'Unlock Trail Monitor Tags' }),
  ]);
  expect(screen).toHavePathname('/roster-ready');
  expect(screen.getByRole('header', { name: 'Roster ready' })).toBeOnTheScreen();
  expect(screen.getByText('Synthetic Valley Club')).toBeOnTheScreen();
  expect(getSessionState().isOnboardingInProgress).toBe(true);

  await fireEvent.press(screen.getByRole('button', { name: 'Start scanning' }));

  expect(recordedSteps).toEqual(['activated', 'unlocked', 'roster_synced', 'onboarding_completed']);
  expect(getSessionState()).toMatchObject({
    activationState: 'activated',
    isLocked: false,
    isOnboardingInProgress: false,
  });
});
