// app/+native-intent.tsx: release builds redirect every non-root link to `/` (V1 has no inbound
// deep links), `debug/...` links are rejected outside demo builds, and in demo builds a
// `debug/scan` link reaches the mounted camera's pipeline (simulateScanBus) and returns null (stay on
// the camera); with no camera mounted (Home) or when rejected it redirects to `/`.
import { redirectSystemPath } from '../../../app/+native-intent';
import {
  DEMO_INVALID_QR_TEXT,
  DEMO_UNREGISTERED_QR_TEXT,
  findDemoTagFixture,
} from '../../../src/api/fake/fixtures';
import { logger } from '../../../src/logging/logger';
import { isDebugDeepLink, parseDeepLink } from '../../../src/features/scanner/deepLinkPath';
import { resolveDemoScanPayload } from '../../../src/features/scanner/demoDebugScanDeepLink';
import { subscribeToSimulatedScans } from '../../../src/features/scanner/simulateScanBus';
import {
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

const UNLOCKED_TABS_SESSION: Partial<SessionState> = {
  activationState: 'activated',
  isPasscodeSet: true,
  isOnboardingInProgress: false,
  isLocked: false,
};
const VALID_FIXTURE_QR_TEXT = findDemoTagFixture('valid_with_emergency_contact').qrText;
const DEBUG_SCAN_VALID_LINK = 'trailmonitortags-demo://debug/scan?payload=valid';

const simulatedScanListener = jest.fn();
let unsubscribeFromSimulatedScans: () => void = () => undefined;

function redirect(path: string, initial = false) {
  return redirectSystemPath({ path, initial });
}

beforeEach(() => {
  resetSessionStoreForTests();
  simulatedScanListener.mockReset();
  unsubscribeFromSimulatedScans = subscribeToSimulatedScans(simulatedScanListener);
});

afterEach(() => {
  unsubscribeFromSimulatedScans();
  setIsDevelopmentBuild(originalIsDevelopmentBuild);
  if (originalDemoMode === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
  else process.env.EXPO_PUBLIC_DEMO_MODE = originalDemoMode;
});

describe('parseDeepLink', () => {
  it('reads the host of a custom-scheme URL as the first route segment, and the query', () => {
    expect(parseDeepLink('trailmonitortags-demo://debug/scan?payload=valid&x=a%20b+c')).toEqual({
      routeSegments: ['debug', 'scan'],
      queryParameters: { payload: 'valid', x: 'a b c' },
    });
  });

  it('parses plain paths and ignores fragments', () => {
    expect(parseDeepLink('/debug/scan?payload=abc#top')).toEqual({
      routeSegments: ['debug', 'scan'],
      queryParameters: { payload: 'abc' },
    });
    expect(isDebugDeepLink(parseDeepLink('/history'))).toBe(false);
    expect(isDebugDeepLink(parseDeepLink('trailmonitortags:///DEBUG/scan'))).toBe(true);
  });

  it('throws on a malformed percent-escape', () => {
    expect(() => parseDeepLink('/debug/scan?payload=%E0%A4%A')).toThrow();
  });
});

describe('redirectSystemPath outside demo mode', () => {
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    sessionStore.setState(UNLOCKED_TABS_SESSION);
  });

  it.each([
    DEBUG_SCAN_VALID_LINK,
    `trailmonitortags://debug/scan?payload=${VALID_FIXTURE_QR_TEXT}`,
    '/debug/scan?payload=valid',
    'trailmonitortags://debug/anything',
  ])('redirects %p to / without processing it, even when unlocked', (debugLink) => {
    expect(redirect(debugLink)).toBe('/');
    expect(simulatedScanListener).not.toHaveBeenCalled();
  });

  it('redirects debug links to / in release builds too', () => {
    setIsDevelopmentBuild(false);
    expect(redirect(DEBUG_SCAN_VALID_LINK)).toBe('/');
    expect(simulatedScanListener).not.toHaveBeenCalled();
  });

  it('leaves ordinary links unchanged in development builds (dev-client launcher)', () => {
    setIsDevelopmentBuild(true);
    expect(redirect('trailmonitortags://history')).toBe('trailmonitortags://history');
    expect(redirect('/settings')).toBe('/settings');
    expect(redirect('/emergency/history-entry-1')).toBe('/emergency/history-entry-1');
  });

  it.each([
    'trailmonitortags://history',
    '/settings',
    '/emergency/history-entry-1',
    'trailmonitortags://lock',
    'trailmonitortags://expo-development-client/?url=x',
  ])('redirects %p to / in release builds (no inbound deep links in V1)', (ordinaryLink) => {
    setIsDevelopmentBuild(false);
    expect(redirect(ordinaryLink)).toBe('/');
    expect(redirect(ordinaryLink, true)).toBe('/');
  });

  it.each(['/', 'trailmonitortags://', 'trailmonitortags:///'])(
    'leaves the root link %p unchanged in release builds',
    (rootLink) => {
      setIsDevelopmentBuild(false);
      expect(redirect(rootLink)).toBe(rootLink);
    },
  );

  it('redirects a malformed link to / instead of throwing', () => {
    expect(redirect('trailmonitortags://debug/scan?payload=%E0%A4%A')).toBe('/');
  });

  it('treats a demo-mode value other than exactly "1" as off', () => {
    process.env.EXPO_PUBLIC_DEMO_MODE = 'true';
    expect(redirect(DEBUG_SCAN_VALID_LINK)).toBe('/');
    expect(simulatedScanListener).not.toHaveBeenCalled();
  });
});

describe('redirectSystemPath in demo mode', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
  });

  it.each<[string, Partial<SessionState>]>([
    ['locked', { ...UNLOCKED_TABS_SESSION, isLocked: true }],
    ['not activated', { activationState: 'not_activated' }],
    ['still starting up', { activationState: 'unknown' }],
    ['revoked', { activationState: 'revoked' }],
    ['onboarding', { ...UNLOCKED_TABS_SESSION, isOnboardingInProgress: true }],
    ['without a device passcode', { ...UNLOCKED_TABS_SESSION, isPasscodeSet: false }],
  ])('rejects a debug scan while %s', (_sessionDescription, sessionChanges) => {
    sessionStore.setState(sessionChanges);

    expect(redirect(DEBUG_SCAN_VALID_LINK)).toBe('/');
    expect(redirect(DEBUG_SCAN_VALID_LINK, true)).toBe('/');
    expect(simulatedScanListener).not.toHaveBeenCalled();
  });

  describe('while unlocked', () => {
    beforeEach(() => {
      sessionStore.setState(UNLOCKED_TABS_SESSION);
    });

    it('feeds a fixture key into the scan pipeline and stays on the camera (null)', () => {
      expect(redirect(DEBUG_SCAN_VALID_LINK)).toBeNull();
      expect(simulatedScanListener).toHaveBeenCalledTimes(1);
      expect(simulatedScanListener).toHaveBeenCalledWith(VALID_FIXTURE_QR_TEXT);
    });

    it('feeds a raw 64-hex payload unchanged', () => {
      const upperCaseQrText = 'AB'.repeat(32);
      expect(redirect(`/debug/scan?payload=${upperCaseQrText}`)).toBeNull();
      expect(simulatedScanListener).toHaveBeenCalledWith(upperCaseQrText);
    });

    it.each([
      ['valid_no_contact', findDemoTagFixture('valid_without_emergency_contact').qrText],
      ['expired', findDemoTagFixture('expired').qrText],
      ['not_yet_valid', findDemoTagFixture('not_yet_valid').qrText],
      ['revoked', findDemoTagFixture('revoked').qrText],
      ['rider_inactive', findDemoTagFixture('rider_inactive').qrText],
      ['rider_cancelled', findDemoTagFixture('rider_cancelled').qrText],
      ['tag_damaged', findDemoTagFixture('tag_damaged').qrText],
      ['cancelled', findDemoTagFixture('unrecognised_status_cancelled').qrText],
      ['other_club', findDemoTagFixture('other_club').qrText],
      ['unknown', DEMO_UNREGISTERED_QR_TEXT],
      ['invalid', DEMO_INVALID_QR_TEXT],
    ])('resolves fixture key %p', (fixtureKey, expectedPayload) => {
      expect(resolveDemoScanPayload(fixtureKey)).toBe(expectedPayload);
    });

    it.each([
      '/debug/scan',
      '/debug/scan?payload=',
      '/debug/scan?payload=not-a-key',
      '/debug/scan?payload=toString',
      `/debug/scan?payload=${'a'.repeat(63)}`,
      '/debug/other?payload=valid',
      '/debug/scan?payload=%E0%A4%A',
    ])('rejects %p without processing it', (debugLink) => {
      expect(redirect(debugLink)).toBe('/');
      expect(simulatedScanListener).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      'leaves ordinary links unchanged (development build: %p)',
      (isDevelopmentBuild) => {
        setIsDevelopmentBuild(isDevelopmentBuild);
        expect(redirect('trailmonitortags-demo://history')).toBe('trailmonitortags-demo://history');
      },
    );

    it('redirects to / (Home) and logs scanner_not_mounted when no camera is mounted', () => {
      unsubscribeFromSimulatedScans();
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
      expect(redirect(DEBUG_SCAN_VALID_LINK)).toBe('/');
      expect(warnSpy).toHaveBeenCalledWith('deep_link.debug_link_rejected', {
        reason: 'scanner_not_mounted',
      });
      warnSpy.mockRestore();
    });
  });
});
