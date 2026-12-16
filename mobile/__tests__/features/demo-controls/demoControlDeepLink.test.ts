// The demo control links end to end through app/+native-intent.tsx: applied only in demo builds,
// on every root route, with no navigation for a link arriving while the app runs; rejected to `/`
// with nothing applied when invalid or outside demo builds; never able to unlock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { redirectSystemPath } from '../../../app/+native-intent';
import { getFakeApiScenario, resetFakeApiScenario } from '../../../src/api/fake/FakeApiClient';
import {
  DEMO_CONTROLS_SENTINEL,
  demoControlDeepLinkHandler,
} from '../../../src/features/demo-controls/demoControlDeepLink';
import {
  fakeDeviceAuthenticator,
  resetFakeDeviceAuthenticatorScenario,
} from '../../../src/session/fake/FakeDeviceAuthenticator';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
  type SessionState,
} from '../../../src/session/sessionStore';

// Set and deleted in place: Expo's babel transform reads EXPO_PUBLIC_* through the original
// process.env object.
const originalDemoMode = process.env.EXPO_PUBLIC_DEMO_MODE;
const originalIsDevelopmentBuild = __DEV__;

function setIsDevelopmentBuild(isDevelopmentBuild: boolean) {
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = isDevelopmentBuild;
}

const SCENARIO_LINK =
  'trailmonitortags-demo://debug/scenario?revoked=1&offline=1&rosterValidForSeconds=120&latencyMs=250';
const AUTHENTICATOR_FAILURE_LINK = 'trailmonitortags-demo://debug/authenticator?next=failure';
const LOCK_LINK = 'trailmonitortags-demo://debug/lock';
const DEFAULT_FAKE_API_SCENARIO = getFakeApiScenario();

const UNLOCKED_TABS_SESSION: Partial<SessionState> = {
  activationState: 'activated',
  isPasscodeSet: true,
  isOnboardingInProgress: false,
  isLocked: false,
};

function redirect(path: string, initial = false) {
  return redirectSystemPath({ path, initial });
}

async function flushPromises() {
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => {
  resetSessionStoreForTests();
  resetFakeApiScenario();
  resetFakeDeviceAuthenticatorScenario();
});

afterEach(() => {
  resetFakeApiScenario();
  resetFakeDeviceAuthenticatorScenario();
  setIsDevelopmentBuild(originalIsDevelopmentBuild);
  if (originalDemoMode === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
  else process.env.EXPO_PUBLIC_DEMO_MODE = originalDemoMode;
});

describe('outside demo builds', () => {
  beforeEach(() => {
    sessionStore.setState(UNLOCKED_TABS_SESSION);
  });

  it.each([
    [undefined, true],
    [undefined, false],
    ['0', false],
    ['true', false],
  ])(
    'rejects every control link to / and applies nothing (demo mode %p, __DEV__ %p)',
    async (demoModeValue, isDevelopmentBuild) => {
      if (demoModeValue === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
      else process.env.EXPO_PUBLIC_DEMO_MODE = demoModeValue;
      setIsDevelopmentBuild(isDevelopmentBuild);

      for (const controlLink of [
        SCENARIO_LINK,
        AUTHENTICATOR_FAILURE_LINK,
        'trailmonitortags://debug/authenticator?passcodeSet=0',
        LOCK_LINK,
        'trailmonitortags://debug/lock',
      ]) {
        expect(redirect(controlLink)).toBe('/');
        expect(redirect(controlLink, true)).toBe('/');
      }
      await flushPromises();

      expect(getFakeApiScenario()).toEqual(DEFAULT_FAKE_API_SCENARIO);
      expect(await fakeDeviceAuthenticator.authenticate('test')).toEqual({ isAuthenticated: true });
      expect(getSessionState().isLocked).toBe(false);
      expect(getSessionState().isPasscodeSet).toBe(true);
    },
  );
});

describe('in demo builds', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
    setIsDevelopmentBuild(false);
  });

  // Releases the offline hold a test may have left (runs before the outer afterEach).
  afterEach(() => {
    redirect('/debug/scenario?reset=1');
  });

  describe('debug/scenario', () => {
    it('updates the fake API scenario and stays on the current screen', () => {
      sessionStore.setState(UNLOCKED_TABS_SESSION);

      expect(redirect(SCENARIO_LINK)).toBeNull();
      expect(getFakeApiScenario()).toEqual({
        isDeviceRevoked: true,
        isNetworkOffline: true,
        rosterValidForMilliseconds: 120_000,
        simulatedLatencyInMilliseconds: 250,
      });
    });

    it('keeps earlier changes unless reset=1 is given, and resets before applying', () => {
      redirect('/debug/scenario?offline=1');
      redirect('/debug/scenario?revoked=1');
      expect(getFakeApiScenario()).toMatchObject({ isNetworkOffline: true, isDeviceRevoked: true });

      redirect('/debug/scenario?reset=1&latencyMs=10');
      expect(getFakeApiScenario()).toEqual({
        ...DEFAULT_FAKE_API_SCENARIO,
        simulatedLatencyInMilliseconds: 10,
      });

      redirect('/debug/scenario?reset=1');
      expect(getFakeApiScenario()).toEqual(DEFAULT_FAKE_API_SCENARIO);
    });

    it('shows the app offline with offline=1 and online again with offline=0', () => {
      sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isOnline: true });

      redirect('/debug/scenario?offline=1');
      expect(getSessionState().isOnline).toBe(false);

      redirect('/debug/scenario?offline=0');
      expect(getSessionState().isOnline).toBe(true);
    });

    it('shows the app online again after reset=1, unless the reset link sets offline=1', () => {
      redirect('/debug/scenario?offline=1');
      redirect('/debug/scenario?reset=1');
      expect(getSessionState().isOnline).toBe(true);

      redirect('/debug/scenario?reset=1&offline=1');
      expect(getSessionState().isOnline).toBe(false);
    });

    it('holds the app offline against a network event until the scenario goes back online', () => {
      redirect('/debug/scenario?offline=1');

      // What the roster sync network listener does when the OS reports a connection.
      getSessionState().setOnline(true);
      expect(getSessionState().isOnline).toBe(false);

      redirect('/debug/scenario?reset=1');
      getSessionState().setOnline(false);
      getSessionState().setOnline(true);
      expect(getSessionState().isOnline).toBe(true);
    });

    it('leaves the connection state alone for a scenario that does not change it', () => {
      sessionStore.setState({ isOnline: false });
      redirect('/debug/scenario?revoked=1&latencyMs=10');
      expect(getSessionState().isOnline).toBe(false);
    });

    it('navigates to / when the link launched the app', () => {
      expect(redirect(SCENARIO_LINK, true)).toBe('/');
      expect(getFakeApiScenario().isDeviceRevoked).toBe(true);
    });
  });

  describe('debug/authenticator', () => {
    it.each([
      ['failure', { isAuthenticated: false, failureKind: 'authentication_failed' }],
      ['cancel', { isAuthenticated: false, failureKind: 'user_cancel' }],
      ['success', { isAuthenticated: true }],
    ])('sets the next authentication outcome to %p', async (nextOutcome, expectedOutcome) => {
      redirect('/debug/authenticator?next=failure');
      expect(redirect(`/debug/authenticator?next=${nextOutcome}`)).toBeNull();
      expect(await fakeDeviceAuthenticator.authenticate('test')).toEqual(expectedOutcome);
    });

    it('sets the passcode state and re-checks it so the root gate reacts at once', async () => {
      sessionStore.setState(UNLOCKED_TABS_SESSION);

      expect(redirect('/debug/authenticator?passcodeSet=0')).toBeNull();
      await flushPromises();
      expect(await fakeDeviceAuthenticator.isDevicePasscodeSet()).toBe(false);
      expect(getSessionState().isPasscodeSet).toBe(false);

      redirect('/debug/authenticator?passcodeSet=1');
      await flushPromises();
      expect(getSessionState().isPasscodeSet).toBe(true);
    });

    it('leaves the passcode state alone when only the outcome changes', async () => {
      sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isPasscodeSet: 'unknown' });
      redirect(AUTHENTICATOR_FAILURE_LINK);
      await flushPromises();
      expect(getSessionState().isPasscodeSet).toBe('unknown');
    });
  });

  describe('debug/lock', () => {
    it('locks an unlocked app and stays on the current screen', () => {
      sessionStore.setState(UNLOCKED_TABS_SESSION);
      expect(redirect(LOCK_LINK)).toBeNull();
      expect(getSessionState().isLocked).toBe(true);
    });

    it('leaves an already locked app locked', () => {
      sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isLocked: true });
      expect(redirect(LOCK_LINK)).toBeNull();
      expect(getSessionState().isLocked).toBe(true);
    });
  });

  it.each<[string, Partial<SessionState>]>([
    ['locked', { ...UNLOCKED_TABS_SESSION, isLocked: true }],
    ['not activated', { activationState: 'not_activated', isLocked: false }],
    ['still starting up', { activationState: 'unknown' }],
    ['revoked', { activationState: 'revoked' }],
    ['onboarding', { ...UNLOCKED_TABS_SESSION, isOnboardingInProgress: true }],
  ])('applies control links while %s', (_sessionDescription, sessionChanges) => {
    sessionStore.setState(sessionChanges);

    expect(redirect('/debug/scenario?offline=1')).toBeNull();
    expect(getFakeApiScenario().isNetworkOffline).toBe(true);
    expect(redirect(LOCK_LINK)).toBeNull();
    expect(getSessionState().isLocked).toBe(true);
  });

  it('never unlocks: every valid control leaves a locked app locked', async () => {
    sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isLocked: true });
    for (const controlLink of [
      '/debug/scenario?reset=1',
      '/debug/scenario?revoked=0&offline=0',
      '/debug/authenticator?next=success',
      '/debug/authenticator?passcodeSet=1&next=success',
      LOCK_LINK,
    ]) {
      expect(redirect(controlLink)).toBeNull();
    }
    await flushPromises();
    expect(getSessionState().isLocked).toBe(true);
  });

  it.each([
    '/debug/scenario',
    '/debug/scenario?revoked=true',
    '/debug/scenario?revoked=1&unknown=1',
    '/debug/authenticator?next=unlock',
    '/debug/lock?unlock=1',
    '/debug/unlock',
    '/debug/scenario?revoked=%E0%A4%A',
  ])('rejects %p to / and applies nothing', async (invalidLink) => {
    sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isLocked: true });

    expect(redirect(invalidLink)).toBe('/');
    await flushPromises();

    expect(getFakeApiScenario()).toEqual(DEFAULT_FAKE_API_SCENARIO);
    expect(await fakeDeviceAuthenticator.authenticate('test')).toEqual({ isAuthenticated: true });
    expect(getSessionState().isLocked).toBe(true);
  });

  it('rejects a partly valid link without applying its valid part', () => {
    expect(redirect('/debug/scenario?revoked=1&offline=maybe')).toBe('/');
    expect(getFakeApiScenario().isDeviceRevoked).toBe(false);
  });

  it('keeps the debug scan rule: a scan link is still rejected while locked', () => {
    sessionStore.setState({ ...UNLOCKED_TABS_SESSION, isLocked: true });
    expect(redirect('trailmonitortags-demo://debug/scan?payload=valid')).toBe('/');
  });
});

it('keeps the demo controls sentinel in sync with scripts/check-no-demo-in-prod.sh', () => {
  const mobileDirectory = join(__dirname, '..', '..', '..');
  const bundleCheckScript = readFileSync(
    join(mobileDirectory, 'scripts', 'check-no-demo-in-prod.sh'),
    'utf8',
  );
  const probeEntrySource = readFileSync(
    join(mobileDirectory, 'scripts', 'bundle-check', 'demoGateProbeEntry.ts'),
    'utf8',
  );

  expect(DEMO_CONTROLS_SENTINEL).toBe('TMT_DEMO_CONTROLS_SENTINEL');
  expect(demoControlDeepLinkHandler.demoControlsSentinel).toBe(DEMO_CONTROLS_SENTINEL);
  expect(bundleCheckScript).toContain(`DEMO_CONTROLS_SENTINEL='${DEMO_CONTROLS_SENTINEL}'`);
  expect(probeEntrySource).toContain('redirectSystemPath');
});
