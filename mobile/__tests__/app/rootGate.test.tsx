import * as SplashScreen from 'expo-splash-screen';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import TabsLayout from '../../app/(tabs)/_layout';
import HistoryTabScreen from '../../app/(tabs)/history';
import HomeTabScreen from '../../app/(tabs)/index';
import SettingsTabScreen from '../../app/(tabs)/settings';
import ActivateScreen from '../../app/(onboarding)/activate';
import RootLayout from '../../app/_layout';
import LockScreen from '../../app/lock';
import PasscodeRequiredScreen from '../../app/passcode-required';
import RevokedScreen from '../../app/revoked';
import { startAppLifecycle, type AppLifecycleOptions } from '../../src/app-shell/appLifecycle';
import { PRIVACY_COVER_TEST_ID } from '../../src/components/PrivacyCover';
import { recordAppActivity } from '../../src/session/appLock';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
  type SessionState,
} from '../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
  hideAsync: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('../../src/app-shell/appLifecycle', () => ({ startAppLifecycle: jest.fn() }));
jest.mock('../../src/session/appLock', () => ({
  ...jest.requireActual('../../src/session/appLock'),
  recordAppActivity: jest.fn(),
}));

const startAppLifecycleMock = jest.mocked(startAppLifecycle);
const retryStartupMock = jest.fn();
const stopAppLifecycleMock = jest.fn();
let latestLifecycleOptions: AppLifecycleOptions | null = null;

// Stand-ins for routes whose real screens need more set-up than this test gives them; each records
// that it rendered, so a test can prove the gate never mounted it.
const mountedStubRouteNames = new Set<string>();

function createStubRouteScreen(routeName: string) {
  return function StubRouteScreen() {
    mountedStubRouteNames.add(routeName);
    return null;
  };
}

const APP_ROUTES = {
  _layout: RootLayout,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': HomeTabScreen,
  '(tabs)/history': HistoryTabScreen,
  '(tabs)/settings': SettingsTabScreen,
  '(onboarding)/activate': ActivateScreen,
  '(onboarding)/activated': createStubRouteScreen('activated'),
  '(onboarding)/roster-ready': createStubRouteScreen('roster-ready'),
  scan: createStubRouteScreen('scan'),
  'emergency/[historyId]': createStubRouteScreen('emergency'),
  lock: LockScreen,
  revoked: RevokedScreen,
  'passcode-required': PasscodeRequiredScreen,
};

const ACTIVATED_AND_UNLOCKED: Partial<SessionState> = {
  activationState: 'activated',
  isPasscodeSet: true,
  isOnboardingInProgress: false,
  isLocked: false,
};

async function renderAppWithSession(sessionChanges: Partial<SessionState>) {
  sessionStore.setState(sessionChanges);
  return renderRouter(APP_ROUTES, { initialUrl: '/' });
}

beforeEach(() => {
  jest.clearAllMocks();
  mountedStubRouteNames.clear();
  resetSessionStoreForTests();
  hydrateAppSettingsFromStorage();
  latestLifecycleOptions = null;
  startAppLifecycleMock.mockImplementation((options) => {
    latestLifecycleOptions = options;
    return { retryStartup: retryStartupMock, stop: stopAppLifecycleMock };
  });
});

describe('root gate', () => {
  it('shows no route while the session is loading', async () => {
    await renderAppWithSession({ activationState: 'unknown' });
    expect(screen.getByTestId('root-gate')).toBeOnTheScreen();
    expect(screen.queryByRole('header')).toBeNull();
  });

  it.each([
    ['onboarding', { activationState: 'not_activated' }, 'Activate this device'],
    ['revoked', { activationState: 'revoked' }, 'Access revoked'],
    [
      'passcode_required',
      { activationState: 'activated', isPasscodeSet: false },
      'Set a device passcode',
    ],
    [
      'onboarding in progress',
      { activationState: 'activated', isPasscodeSet: true, isOnboardingInProgress: true },
      'Finish setup',
    ],
    [
      'lock',
      { activationState: 'activated', isPasscodeSet: true, isLocked: true },
      'Trail Monitor Tags is locked',
    ],
    ['tabs', ACTIVATED_AND_UNLOCKED, 'Home'],
  ] as const)('shows the %s screen', async (_routeName, sessionChanges, expectedHeader) => {
    await renderAppWithSession(sessionChanges);
    expect(screen.getByRole('header', { name: expectedHeader })).toBeOnTheScreen();
  });
});

describe('native splash', () => {
  it('stays up while loading and hides once the gate knows the screen', async () => {
    await renderAppWithSession({ activationState: 'unknown' });
    expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

    await act(async () => sessionStore.setState({ activationState: 'not_activated' }));
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });

  it('hides when the startup failed, so the retry is visible', async () => {
    await renderAppWithSession({ activationState: 'unknown' });
    await act(async () => latestLifecycleOptions?.onStartupStatusChange('failed'));
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });
});

describe('root gate transitions', () => {
  it('replaces the tabs with the lock screen when the app locks, and back after unlock', async () => {
    await renderAppWithSession(ACTIVATED_AND_UNLOCKED);
    expect(screen.getByRole('header', { name: 'Home' })).toBeOnTheScreen();

    await act(async () => getSessionState().setLocked(true));
    expect(screen.getByRole('header', { name: 'Trail Monitor Tags is locked' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Home' })).toBeNull();

    await act(async () => getSessionState().setLocked(false));
    expect(screen.getByRole('header', { name: 'Home' })).toBeOnTheScreen();
  });

  it('moves from onboarding to the tabs once onboarding completes and the app is unlocked', async () => {
    await renderAppWithSession({ ...ACTIVATED_AND_UNLOCKED, isOnboardingInProgress: true });
    expect(screen.getByRole('header', { name: 'Finish setup' })).toBeOnTheScreen();

    await act(async () => getSessionState().completeOnboarding());
    expect(screen.getByRole('header', { name: 'Home' })).toBeOnTheScreen();
  });

  it('shows the revoked screen when the session is revoked while on the tabs', async () => {
    await renderAppWithSession(ACTIVATED_AND_UNLOCKED);
    await act(async () => sessionStore.setState({ activationState: 'revoked', isLocked: true }));
    expect(screen.getByRole('header', { name: 'Access revoked' })).toBeOnTheScreen();
  });

  it.each(['/history', '/settings'])(
    'does not open the protected %s route while locked',
    async (protectedUrl) => {
      sessionStore.setState({ ...ACTIVATED_AND_UNLOCKED, isLocked: true });
      await renderRouter(APP_ROUTES, { initialUrl: protectedUrl });
      expect(
        screen.getByRole('header', { name: 'Trail Monitor Tags is locked' }),
      ).toBeOnTheScreen();
      expect(screen.queryByRole('header', { name: 'History' })).toBeNull();
      expect(screen.queryByRole('header', { name: 'Settings' })).toBeNull();
    },
  );

  it('opens the emergency route when unlocked (the stub really mounts)', async () => {
    sessionStore.setState(ACTIVATED_AND_UNLOCKED);
    await renderRouter(APP_ROUTES, { initialUrl: '/emergency/x' });
    expect(screen).toHavePathname('/emergency/x');
    expect(mountedStubRouteNames.has('emergency')).toBe(true);
  });

  it.each<[string, Partial<SessionState>, string]>([
    ['locked', { ...ACTIVATED_AND_UNLOCKED, isLocked: true }, 'Trail Monitor Tags is locked'],
    ['not activated', { activationState: 'not_activated' }, 'Activate this device'],
    ['revoked', { activationState: 'revoked' }, 'Access revoked'],
  ])(
    'does not open the emergency route while %s',
    async (_sessionDescription, sessionChanges, expectedHeader) => {
      sessionStore.setState(sessionChanges);
      await renderRouter(APP_ROUTES, { initialUrl: '/emergency/x' });
      expect(screen.getByRole('header', { name: expectedHeader })).toBeOnTheScreen();
      expect(mountedStubRouteNames.has('emergency')).toBe(false);
    },
  );

  it.each([
    ['/activated', 'activated'],
    ['/roster-ready', 'roster-ready'],
  ])('does not open the onboarding route %s while locked', async (onboardingUrl, routeName) => {
    sessionStore.setState({ ...ACTIVATED_AND_UNLOCKED, isLocked: true });
    await renderRouter(APP_ROUTES, { initialUrl: onboardingUrl });
    expect(screen.getByRole('header', { name: 'Trail Monitor Tags is locked' })).toBeOnTheScreen();
    expect(mountedStubRouteNames.has(routeName)).toBe(false);
  });

  it('locking while on /scan removes the camera route; after unlock the app lands on Home', async () => {
    sessionStore.setState(ACTIVATED_AND_UNLOCKED);
    await renderRouter(APP_ROUTES, { initialUrl: '/scan' });
    expect(mountedStubRouteNames.has('scan')).toBe(true);
    expect(screen).toHavePathname('/scan');

    await act(async () => getSessionState().setLocked(true));
    expect(screen.getByRole('header', { name: 'Trail Monitor Tags is locked' })).toBeOnTheScreen();

    await act(async () => getSessionState().setLocked(false));
    expect(screen.getByRole('header', { name: 'Home' })).toBeOnTheScreen();
    expect(screen).toHavePathname('/');
  });

  it.each<[string, Partial<SessionState>, string]>([
    ['locked', { ...ACTIVATED_AND_UNLOCKED, isLocked: true }, 'Trail Monitor Tags is locked'],
    ['not activated', { activationState: 'not_activated' }, 'Activate this device'],
    ['revoked', { activationState: 'revoked' }, 'Access revoked'],
  ])(
    'does not open the /scan route while %s',
    async (_sessionDescription, sessionChanges, expectedHeader) => {
      sessionStore.setState(sessionChanges);
      await renderRouter(APP_ROUTES, { initialUrl: '/scan' });
      expect(screen.getByRole('header', { name: expectedHeader })).toBeOnTheScreen();
      expect(mountedStubRouteNames.has('scan')).toBe(false);
    },
  );

  it('does not open the lock screen route while not activated', async () => {
    sessionStore.setState({ activationState: 'not_activated' });
    await renderRouter(APP_ROUTES, { initialUrl: '/lock' });
    expect(screen.getByRole('header', { name: 'Activate this device' })).toBeOnTheScreen();
  });
});

describe('tabs', () => {
  it('shows Home, History and Settings tabs and switches between them', async () => {
    await renderAppWithSession(ACTIVATED_AND_UNLOCKED);
    expect(screen.getByRole('button', { name: 'Home' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'History' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('header', { name: 'Settings' })).toBeOnTheScreen();
  });
});

describe('privacy cover', () => {
  it('covers the screen while the flag is set and hides after', async () => {
    await renderAppWithSession(ACTIVATED_AND_UNLOCKED);
    expect(screen.queryByTestId(PRIVACY_COVER_TEST_ID)).toBeNull();

    await act(async () => getSessionState().setPrivacyCoverVisible(true));
    expect(screen.getByTestId(PRIVACY_COVER_TEST_ID)).toBeOnTheScreen();

    await act(async () => getSessionState().setPrivacyCoverVisible(false));
    expect(screen.queryByTestId(PRIVACY_COVER_TEST_ID)).toBeNull();
  });

  it('also covers the loading state', async () => {
    await renderAppWithSession({ activationState: 'unknown', isPrivacyCoverVisible: true });
    expect(screen.getByTestId(PRIVACY_COVER_TEST_ID)).toBeOnTheScreen();
  });
});

describe('app shell wiring', () => {
  it('starts the app lifecycle once on mount and stops it on unmount', async () => {
    const { unmount } = await renderAppWithSession({ activationState: 'unknown' });
    expect(startAppLifecycleMock).toHaveBeenCalledTimes(1);
    expect(stopAppLifecycleMock).not.toHaveBeenCalled();

    await act(async () => unmount());
    expect(stopAppLifecycleMock).toHaveBeenCalledTimes(1);
  });

  it('records app activity for a touch anywhere, captured before children handle it', async () => {
    await renderAppWithSession(ACTIVATED_AND_UNLOCKED);
    await fireEvent(screen.getByTestId('root-gate'), 'touchStartCapture');
    expect(recordAppActivity).toHaveBeenCalledTimes(1);
  });

  it('shows a retry when the startup failed, without any session screen', async () => {
    await renderAppWithSession({ activationState: 'unknown' });
    await act(async () => latestLifecycleOptions?.onStartupStatusChange('failed'));

    expect(screen.getByRole('header', { name: 'Couldn’t start' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(retryStartupMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      latestLifecycleOptions?.onStartupStatusChange('starting');
      sessionStore.setState({ activationState: 'not_activated' });
      latestLifecycleOptions?.onStartupStatusChange('ready');
    });
    expect(screen.queryByRole('header', { name: 'Couldn’t start' })).toBeNull();
    expect(screen.getByRole('header', { name: 'Activate this device' })).toBeOnTheScreen();
  });
});
