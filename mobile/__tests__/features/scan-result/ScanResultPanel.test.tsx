import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { ScanResult, ScanStatus, UnableToVerifyReason } from '../../../src/domain/types';
import { playScanFeedback } from '../../../src/feedback/scanFeedback';
import {
  ScanResultPanel,
  type ScanResultPanelProps,
} from '../../../src/features/scan-result/ScanResultPanel';
import { recordAppActivity } from '../../../src/session/appLock';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';
import { renderWithTheme, TEST_SAFE_AREA_METRICS } from '../../components/renderWithTheme';

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };

// Focus is an external store so a test can blur/refocus the mounted panel, as a pushed route does.
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = require('react');
  const focusListeners = new Set<() => void>();
  const mockFocusState = { isFocused: true };
  return {
    useRouter: () => mockRouter,
    useIsFocused: () =>
      useSyncExternalStore(
        (onFocusChange: () => void) => {
          focusListeners.add(onFocusChange);
          return () => focusListeners.delete(onFocusChange);
        },
        () => mockFocusState.isFocused,
      ),
    mockSetIsFocused: (isFocused: boolean) => {
      mockFocusState.isFocused = isFocused;
      focusListeners.forEach((onFocusChange) => onFocusChange());
    },
  };
});
jest.mock('../../../src/feedback/scanFeedback', () => ({
  playScanFeedback: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));

const { mockSetIsFocused } = jest.requireMock('expo-router') as {
  mockSetIsFocused: (isFocused: boolean) => void;
};
const playScanFeedbackMock = jest.mocked(playScanFeedback);
const recordAppActivityMock = jest.mocked(recordAppActivity);

const RIDER_NAME = 'Alex Morgan';
const CLUB_NAME = 'Pine Ridge Club';
const CONTACT_NAME = 'Jamie Morgan';
const CONTACT_PHONE = '+1 202 555 0142';
const HISTORY_ID = 'history-entry-1';

// 2026-12-16 09:40 local (Europe/London, UTC+0 in December).
const ROSTER_SYNCED_AT = '2026-12-16T09:40:00.000Z';
const PREVIOUSLY_SCANNED_AT = '2026-12-16T08:05:00.000Z';

function buildScanResult(overrides: Partial<ScanResult> = {}): ScanResult {
  return {
    status: 'valid',
    source: 'online',
    qrId: 'qr-id-under-test',
    riderName: RIDER_NAME,
    clubName: CLUB_NAME,
    emergencyContact: { name: CONTACT_NAME, phone: CONTACT_PHONE },
    scannedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

/** A no-personal-data result that still CARRIES personal fields, to prove the panel ignores them. */
function buildResultWithLeakedPersonalData(overrides: Partial<ScanResult>): ScanResult {
  return buildScanResult({
    source: 'offline',
    rosterSyncedAt: ROSTER_SYNCED_AT,
    membershipValidUntil: '2027-12-31',
    previouslyScannedAt: PREVIOUSLY_SCANNED_AT,
    ...overrides,
  });
}

function buildPanelElement(props: Partial<ScanResultPanelProps> = {}) {
  return (
    <ScanResultPanel
      scanResult={buildScanResult()}
      historyId={HISTORY_ID}
      onScanNext={jest.fn()}
      onReturnHome={jest.fn()}
      {...props}
    />
  );
}

/** rerender() replaces the whole tree, so it needs the providers renderWithTheme added. */
async function rerenderPanel(props: Partial<ScanResultPanelProps>) {
  await screen.rerender(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>{buildPanelElement(props)}</ThemeProvider>
    </SafeAreaProvider>,
  );
}

async function renderPanel(props: Partial<ScanResultPanelProps> = {}) {
  return renderWithTheme(buildPanelElement(props), 'light');
}

async function advanceSeconds(seconds: number) {
  await act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });
}

async function setIsFocused(isFocused: boolean) {
  await act(async () => {
    mockSetIsFocused(isFocused);
  });
}

function expectNoPersonalDataOnScreen() {
  for (const personalText of [RIDER_NAME, CLUB_NAME, CONTACT_NAME, CONTACT_PHONE]) {
    expect(screen.queryByText(personalText, { exact: false })).toBeNull();
  }
  expect(screen.queryByText(/2027/)).toBeNull();
  expect(screen.queryByText(/previously scanned/i)).toBeNull();
  expect(screen.queryByText(/verified offline/i)).toBeNull();
  expect(screen.queryByTestId('scan-result-emergency-contact')).toBeNull();
}

let announceForAccessibilitySpy: jest.SpyInstance;
let isScreenReaderEnabledSpy: jest.SpyInstance;
let addAccessibilityEventListenerSpy: jest.SpyInstance;
let screenReaderChangedListener: ((isEnabled: boolean) => void) | undefined;
const removeScreenReaderSubscription = jest.fn();

async function setScreenReaderEnabled(isEnabled: boolean) {
  await act(async () => {
    screenReaderChangedListener?.(isEnabled);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockSetIsFocused(true);
  announceForAccessibilitySpy = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => undefined);
  isScreenReaderEnabledSpy = jest
    .spyOn(AccessibilityInfo, 'isScreenReaderEnabled')
    .mockResolvedValue(false);
  screenReaderChangedListener = undefined;
  addAccessibilityEventListenerSpy = jest
    .spyOn(AccessibilityInfo, 'addEventListener')
    .mockImplementation((eventName, listener) => {
      if (eventName === 'screenReaderChanged') {
        screenReaderChangedListener = listener as (isEnabled: boolean) => void;
      }
      return { remove: removeScreenReaderSubscription } as unknown as ReturnType<
        typeof AccessibilityInfo.addEventListener
      >;
    });
});

afterEach(() => {
  jest.useRealTimers();
  announceForAccessibilitySpy.mockRestore();
  isScreenReaderEnabledSpy.mockRestore();
  addAccessibilityEventListenerSpy.mockRestore();
});

describe('ScanResultPanel: rider statuses', () => {
  it('shows Valid with rider, club and membership date', async () => {
    await renderPanel({ scanResult: buildScanResult({ membershipValidUntil: '2027-12-31' }) });
    expect(screen.getByLabelText('Valid')).toBeOnTheScreen();
    expect(screen.getByText(RIDER_NAME)).toBeOnTheScreen();
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
    expect(screen.getByText('Membership valid until 31 Dec 2027')).toBeOnTheScreen();
  });

  it('omits the membership line when no date is present', async () => {
    await renderPanel();
    expect(screen.queryByText(/Membership valid until/)).toBeNull();
  });

  it('shows Expired with the rider and the reason line', async () => {
    await renderPanel({
      scanResult: buildScanResult({
        status: 'expired',
        tagReason: 'not_yet_valid',
        membershipValidUntil: '2026-11-30',
      }),
    });
    expect(screen.getByLabelText('Expired')).toBeOnTheScreen();
    expect(screen.getByText(RIDER_NAME)).toBeOnTheScreen();
    expect(screen.getByText('Not valid yet')).toBeOnTheScreen();
    expect(screen.queryByText(/30 Nov 2026/)).toBeNull();
    expect(screen.getByTestId('scan-result-emergency-contact')).toBeOnTheScreen();
  });

  it('shows the generic Expired line when the reason is missing', async () => {
    await renderPanel({ scanResult: buildScanResult({ status: 'expired' }) });
    expect(screen.getByText('Tag expired')).toBeOnTheScreen();
  });

  it('shows the damaged-tag reason on Revoked', async () => {
    await renderPanel({
      scanResult: buildScanResult({ status: 'revoked', tagReason: 'tag_damaged' }),
    });
    expect(screen.getByText('Tag damaged. Ask the club.')).toBeOnTheScreen();
  });

  it('shows Revoked with the rider and a revoked notice', async () => {
    await renderPanel({ scanResult: buildScanResult({ status: 'revoked' }) });
    expect(screen.getByLabelText('Revoked')).toBeOnTheScreen();
    expect(screen.getByText(RIDER_NAME)).toBeOnTheScreen();
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
    expect(screen.getByText('Tag revoked')).toBeOnTheScreen();
  });

  it('shows the Offline badge with the roster sync time for an offline result', async () => {
    await renderPanel({
      scanResult: buildScanResult({ source: 'offline', rosterSyncedAt: ROSTER_SYNCED_AT }),
    });
    expect(screen.getByTestId('scan-result-offline-badge')).toBeOnTheScreen();
    expect(screen.getByText('Offline')).toBeOnTheScreen();
    expect(screen.getByText('Verified offline · synced 09:40')).toBeOnTheScreen();
    expect(
      screen.getByTestId('scan-result-offline-badge-icon-cloud-offline-outline', {
        includeHiddenElements: true,
      }),
    ).toBeOnTheScreen();
  });

  it('shows no Offline badge for an online result', async () => {
    await renderPanel();
    expect(screen.queryByTestId('scan-result-offline-badge')).toBeNull();
  });

  it('shows "previously scanned today" with its time', async () => {
    await renderPanel({
      scanResult: buildScanResult({
        status: 'expired',
        previouslyScannedAt: PREVIOUSLY_SCANNED_AT,
      }),
    });
    expect(screen.getByText('Previously scanned today 08:05')).toBeOnTheScreen();
  });

  it('renders in dark mode', async () => {
    await renderWithTheme(buildPanelElement(), 'dark');
    expect(screen.getByLabelText('Valid')).toBeOnTheScreen();
  });
});

describe('ScanResultPanel: no personal data (Q7)', () => {
  // buildResultWithLeakedPersonalData is an offline result, so unknown_tag uses the offline copy.
  const REASON_CASES: readonly [UnableToVerifyReason, string, boolean][] = [
    ['unknown_tag', 'Not on the offline roster', true],
    ['roster_expired', 'Offline roster has expired', true],
    ['no_roster', 'No roster on this device', true],
    ['connection_failed', 'Couldn’t verify — no connection', true],
    ['unrecognised_status', 'Unrecognised tag status', false],
    ['club_inactive', 'No active clubs', false],
  ];

  it.each(REASON_CASES)(
    'unable_to_verify (%s) shows only "%s" and the right next action',
    async (reason, expectedTitle, offersSyncNow) => {
      const onSyncNow = jest.fn();
      await renderPanel({
        scanResult: buildResultWithLeakedPersonalData({ status: 'unable_to_verify', reason }),
        onSyncNow,
      });
      expect(screen.getByLabelText('Unable to verify')).toBeOnTheScreen();
      expect(screen.getByText(expectedTitle)).toBeOnTheScreen();
      expect(screen.getByTestId('scan-result-scan-next')).toBeOnTheScreen();
      if (offersSyncNow) {
        expect(screen.getByTestId('scan-result-sync-now')).toBeOnTheScreen();
      } else {
        expect(screen.queryByTestId('scan-result-sync-now')).toBeNull();
      }
      expectNoPersonalDataOnScreen();
    },
  );

  it('invalid_qr shows only its reason and Scan next', async () => {
    await renderPanel({
      scanResult: buildResultWithLeakedPersonalData({ status: 'invalid_qr' }),
      onSyncNow: jest.fn(),
    });
    expect(screen.getByLabelText('Invalid QR')).toBeOnTheScreen();
    expect(screen.getByText('This isn’t a Trail Monitor Tags code')).toBeOnTheScreen();
    expect(screen.getByTestId('scan-result-scan-next')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan-result-sync-now')).toBeNull();
    expectNoPersonalDataOnScreen();
  });

  it('shows Tag not found for an online 404, with no personal data and no Sync now', async () => {
    await renderPanel({
      scanResult: buildResultWithLeakedPersonalData({
        status: 'invalid_qr',
        source: 'online',
        invalidQrCause: 'tag_not_found',
      }),
      onSyncNow: jest.fn(),
    });
    expect(screen.getByLabelText('Invalid QR')).toBeOnTheScreen();
    expect(screen.getByText('Tag not found')).toBeOnTheScreen();
    expect(
      screen.getByText('This tag isn’t registered with the clubs on this scanner.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('scan-result-sync-now')).toBeNull();
    expectNoPersonalDataOnScreen();
  });

  it('shows the no active clubs body for club_inactive', async () => {
    await renderPanel({
      scanResult: buildResultWithLeakedPersonalData({
        status: 'unable_to_verify',
        reason: 'club_inactive',
        source: 'online',
      }),
    });
    expect(
      screen.getByText('This scanner has no active clubs. Ask your platform admin.'),
    ).toBeOnTheScreen();
  });

  it('never puts the rider name in the announcement for a no-data status', async () => {
    await renderPanel({
      scanResult: buildResultWithLeakedPersonalData({
        status: 'unable_to_verify',
        reason: 'unknown_tag',
      }),
    });
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(
      'Unable to verify. Not on the offline roster. Tap Next Scan to continue, or Home to leave.',
    );
  });

  it.each<UnableToVerifyReason>(['unknown_tag', 'roster_expired', 'unrecognised_status'])(
    'offline unable_to_verify (%s) shows the Offline marker with the roster sync time only',
    async (reason) => {
      await renderPanel({
        scanResult: buildResultWithLeakedPersonalData({
          status: 'unable_to_verify',
          reason,
          rosterSyncedAt: undefined,
        }),
        rosterLastSyncedAt: ROSTER_SYNCED_AT,
      });
      const offlineBadge = screen.getByTestId('scan-result-offline-badge');
      expect(offlineBadge).toHaveAccessibleName('Offline. Synced 09:40');
      expect(screen.getByText('Offline')).toBeOnTheScreen();
      expect(screen.getByText('Synced 09:40')).toBeOnTheScreen();
      expect(
        screen.getByTestId('scan-result-offline-badge-icon-cloud-offline-outline', {
          includeHiddenElements: true,
        }),
      ).toBeOnTheScreen();
      expectNoPersonalDataOnScreen();
    },
  );

  it("prefers the result's own roster sync time for the Offline marker", async () => {
    await renderPanel({
      scanResult: buildScanResult({
        status: 'unable_to_verify',
        reason: 'unknown_tag',
        source: 'offline',
        rosterSyncedAt: ROSTER_SYNCED_AT,
      }),
      rosterLastSyncedAt: '2026-12-16T07:15:00.000Z',
    });
    expect(screen.getByText('Synced 09:40')).toBeOnTheScreen();
  });

  it('shows just "Offline" when no roster sync time is known (no_roster)', async () => {
    await renderPanel({
      scanResult: buildScanResult({
        status: 'unable_to_verify',
        reason: 'no_roster',
        source: 'offline',
      }),
    });
    expect(screen.getByTestId('scan-result-offline-badge')).toHaveAccessibleName('Offline');
    expect(screen.queryByText(/Synced/)).toBeNull();
  });

  it('shows no Offline marker on invalid_qr', async () => {
    await renderPanel({
      scanResult: buildScanResult({ status: 'invalid_qr', source: undefined }),
      rosterLastSyncedAt: ROSTER_SYNCED_AT,
    });
    expect(screen.queryByTestId('scan-result-offline-badge')).toBeNull();
  });

  it('hides Sync now when the host gives no onSyncNow', async () => {
    await renderPanel({
      scanResult: buildScanResult({ status: 'unable_to_verify', reason: 'no_roster' }),
    });
    expect(screen.queryByTestId('scan-result-sync-now')).toBeNull();
  });

  it('Sync now calls onSyncNow and records activity', async () => {
    const onSyncNow = jest.fn();
    const onScanNext = jest.fn();
    await renderPanel({
      scanResult: buildScanResult({ status: 'unable_to_verify', reason: 'roster_expired' }),
      onSyncNow,
      onScanNext,
    });
    recordAppActivityMock.mockClear();
    await fireEvent.press(screen.getByTestId('scan-result-sync-now'));
    expect(onSyncNow).toHaveBeenCalledTimes(1);
    expect(onScanNext).not.toHaveBeenCalled();
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
  });
});

describe('ScanResultPanel: Emergency details button (Q6)', () => {
  const RIDER_STATUSES: readonly ScanStatus[] = ['valid', 'expired', 'revoked'];

  it.each(RIDER_STATUSES)('shows the button on %s when a contact exists', async (status) => {
    await renderPanel({ scanResult: buildScanResult({ status }) });
    expect(screen.getByTestId('scan-result-emergency-contact')).toBeOnTheScreen();
    expect(screen.getByText('Emergency details')).toBeOnTheScreen();
  });

  it.each(RIDER_STATUSES)('hides the button on %s without a contact', async (status) => {
    await renderPanel({ scanResult: buildScanResult({ status, emergencyContact: undefined }) });
    expect(screen.queryByTestId('scan-result-emergency-contact')).toBeNull();
  });

  it.each<Partial<ScanResult>>([
    { status: 'unable_to_verify', reason: 'unknown_tag' },
    { status: 'invalid_qr' },
  ])('never shows the button on $status, even with a contact', async (overrides) => {
    await renderPanel({ scanResult: buildScanResult(overrides) });
    expect(screen.queryByTestId('scan-result-emergency-contact')).toBeNull();
  });

  it('pushes the emergency route for this history id', async () => {
    await renderPanel({ scanResult: buildScanResult({ status: 'revoked' }) });
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/emergency/[historyId]',
      params: { historyId: HISTORY_ID },
    });
    expect(recordAppActivityMock).toHaveBeenCalled();
  });

  it('pushes the emergency route once for a double tap', async () => {
    await renderPanel({ scanResult: buildScanResult({ status: 'expired' }) });
    const emergencyContactButton = screen.getByTestId('scan-result-emergency-contact');
    await fireEvent.press(emergencyContactButton);
    await fireEvent.press(emergencyContactButton);
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });

  it('allows opening the emergency route again after returning to the panel', async () => {
    await renderPanel({ scanResult: buildScanResult({ status: 'expired' }) });
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    await setIsFocused(false);
    await setIsFocused(true);
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    expect(mockRouter.push).toHaveBeenCalledTimes(2);
  });
});

describe('ScanResultPanel: auto-return to Home', () => {
  it('counts down 10 → 0 on Valid and calls onReturnHome exactly once', async () => {
    const onReturnHome = jest.fn();
    const onScanNext = jest.fn();
    await renderPanel({ onReturnHome, onScanNext });
    expect(screen.getByText('Returning to Home in 10s')).toBeOnTheScreen();
    await advanceSeconds(1);
    expect(screen.getByText('Returning to Home in 9s')).toBeOnTheScreen();
    await advanceSeconds(8);
    expect(screen.getByText('Returning to Home in 1s')).toBeOnTheScreen();
    expect(onReturnHome).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
    await advanceSeconds(60);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
    expect(onScanNext).not.toHaveBeenCalled();
  });

  it.each<Partial<ScanResult>>([
    { status: 'expired' },
    { status: 'revoked' },
    { status: 'unable_to_verify', reason: 'connection_failed' },
    { status: 'invalid_qr' },
  ])('returns Home after 30 s on $status, with a countdown', async (overrides) => {
    const onReturnHome = jest.fn();
    await renderPanel({ scanResult: buildScanResult(overrides), onReturnHome });
    expect(screen.getByTestId('scan-result-auto-reset')).toBeOnTheScreen();
    expect(screen.getByText('Returning to Home in 30s')).toBeOnTheScreen();
    await advanceSeconds(29);
    expect(onReturnHome).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
  });

  it('pauses while unfocused and restarts from full when focus returns', async () => {
    const onReturnHome = jest.fn();
    await renderPanel({ onReturnHome });
    await advanceSeconds(8);
    await setIsFocused(false);
    expect(screen.getByText('Paused')).toBeOnTheScreen();
    await advanceSeconds(60);
    expect(onReturnHome).not.toHaveBeenCalled();

    await setIsFocused(true);
    expect(screen.getByText('Returning to Home in 10s')).toBeOnTheScreen();
    await advanceSeconds(9);
    expect(onReturnHome).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
  });

  it('stops counting as soon as Emergency details is pressed, before the blur arrives', async () => {
    const onReturnHome = jest.fn();
    await renderPanel({ onReturnHome });
    await advanceSeconds(8);
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    await advanceSeconds(1.5);
    expect(onReturnHome).not.toHaveBeenCalled();

    // The ICE screen opens (blur), stays open, and is closed again (focus): the countdown restarts.
    await setIsFocused(false);
    await advanceSeconds(60);
    expect(onReturnHome).not.toHaveBeenCalled();
    await setIsFocused(true);
    await advanceSeconds(9);
    expect(onReturnHome).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
  });

  it('does not freeze the countdown if the emergency push never blurs the panel', async () => {
    const onReturnHome = jest.fn();
    await renderPanel({ onReturnHome });
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    await advanceSeconds(1.5);

    // The safety timeout (2 s) releases the press; the countdown carries on and the button works.
    await advanceSeconds(10.5);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
    expect(mockRouter.push).toHaveBeenCalledTimes(2);
  });

  it('pauses while the user touches the panel', async () => {
    const onReturnHome = jest.fn();
    await renderPanel({ onReturnHome });
    const panel = screen.getByTestId('scan-result-panel');
    await fireEvent(panel, 'touchStart');
    await advanceSeconds(60);
    expect(onReturnHome).not.toHaveBeenCalled();
    await fireEvent(panel, 'touchEnd');
    await advanceSeconds(10);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
  });

  it('Next Scan calls onScanNext only, and records activity', async () => {
    const onScanNext = jest.fn();
    const onReturnHome = jest.fn();
    await renderPanel({
      scanResult: buildScanResult({ status: 'expired' }),
      onScanNext,
      onReturnHome,
    });
    recordAppActivityMock.mockClear();
    await fireEvent.press(screen.getByTestId('scan-result-scan-next'));
    expect(screen.getByText('Next Scan')).toBeOnTheScreen();
    expect(onScanNext).toHaveBeenCalledTimes(1);
    expect(onReturnHome).not.toHaveBeenCalled();
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
  });

  it('Home calls onReturnHome only, and records activity', async () => {
    const onScanNext = jest.fn();
    const onReturnHome = jest.fn();
    await renderPanel({ onScanNext, onReturnHome });
    recordAppActivityMock.mockClear();
    await fireEvent.press(screen.getByTestId('scan-result-home'));
    expect(onReturnHome).toHaveBeenCalledTimes(1);
    expect(onScanNext).not.toHaveBeenCalled();
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
  });
});

describe('ScanResultPanel: feedback, activity and announcement', () => {
  it('plays feedback and records activity once per history id, not per re-render', async () => {
    const onScanNext = jest.fn();
    const scanResult = buildScanResult({ status: 'expired' });
    await renderPanel({ scanResult, onScanNext });
    expect(playScanFeedbackMock).toHaveBeenCalledTimes(1);
    expect(playScanFeedbackMock).toHaveBeenCalledWith('expired', {
      soundEnabled: expect.any(Boolean),
      hapticsEnabled: expect.any(Boolean),
      keepAwakeEnabled: expect.any(Boolean),
      themePreference: expect.any(String),
    });
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);

    // Re-render with a new object and callback but the same scan.
    await rerenderPanel({ scanResult: { ...scanResult }, onScanNext: jest.fn() });
    expect(playScanFeedbackMock).toHaveBeenCalledTimes(1);

    await rerenderPanel({
      scanResult: buildScanResult({ status: 'revoked' }),
      historyId: 'history-entry-2',
    });
    expect(playScanFeedbackMock).toHaveBeenCalledTimes(2);
    expect(playScanFeedbackMock).toHaveBeenLastCalledWith('revoked', expect.any(Object));
  });

  it('announces status, rider and detail for VoiceOver', async () => {
    await renderPanel({
      scanResult: buildScanResult({
        source: 'offline',
        rosterSyncedAt: ROSTER_SYNCED_AT,
        membershipValidUntil: '2027-12-31',
      }),
    });
    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(
      'Valid. Alex Morgan. Membership valid until 31 Dec 2027. Verified offline. Tap Next Scan to continue, or Home to leave.',
    );
  });

  it('includes the reason line in the Revoked announcement', async () => {
    await renderPanel({
      scanResult: buildScanResult({ status: 'revoked', tagReason: 'rider_cancelled' }),
    });
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(
      'Revoked. Alex Morgan. Rider cancelled. Tap Next Scan to continue, or Home to leave.',
    );
  });

  it('is not a live region, so the countdown is not re-read every second', async () => {
    await renderPanel();
    expect(screen.getByTestId('scan-result-panel').props.accessibilityLiveRegion).toBeUndefined();
    await advanceSeconds(2);
    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);
  });
});

describe('ScanResultPanel: screen reader on (VoiceOver/TalkBack)', () => {
  it.each<Partial<ScanResult>>([{ status: 'valid' }, { status: 'expired' }])(
    'does not auto-return $status and asks the user to tap Next Scan or Home',
    async (overrides) => {
      isScreenReaderEnabledSpy.mockResolvedValue(true);
      const onScanNext = jest.fn();
      const onReturnHome = jest.fn();
      await renderPanel({ scanResult: buildScanResult(overrides), onScanNext, onReturnHome });
      await act(async () => undefined);

      expect(screen.getByText('Tap Next Scan to continue, or Home to leave.')).toBeOnTheScreen();
      expect(screen.queryByTestId('scan-result-auto-reset')).toBeNull();
      await advanceSeconds(120);
      expect(onReturnHome).not.toHaveBeenCalled();
      expect(onScanNext).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('scan-result-scan-next'));
      expect(onScanNext).toHaveBeenCalledTimes(1);
    },
  );

  it('stops the countdown when the screen reader turns on, and restarts it from full when it turns off', async () => {
    const onReturnHome = jest.fn();
    await renderPanel({ onReturnHome });
    await advanceSeconds(8);

    await setScreenReaderEnabled(true);
    expect(screen.getByText('Tap Next Scan to continue, or Home to leave.')).toBeOnTheScreen();
    await advanceSeconds(60);
    expect(onReturnHome).not.toHaveBeenCalled();

    await setScreenReaderEnabled(false);
    expect(screen.getByText('Returning to Home in 10s')).toBeOnTheScreen();
    expect(screen.queryByText('Tap Next Scan to continue, or Home to leave.')).toBeNull();
    await advanceSeconds(10);
    expect(onReturnHome).toHaveBeenCalledTimes(1);
  });

  it('subscribes to screenReaderChanged and unsubscribes on unmount', async () => {
    const { unmount } = await renderPanel();
    expect(addAccessibilityEventListenerSpy).toHaveBeenCalledWith(
      'screenReaderChanged',
      expect.any(Function),
    );
    await act(async () => {
      unmount();
    });
    expect(removeScreenReaderSubscription).toHaveBeenCalledTimes(1);
  });
});
