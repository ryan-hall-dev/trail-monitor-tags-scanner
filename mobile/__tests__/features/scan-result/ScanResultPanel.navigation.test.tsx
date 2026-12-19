// Integration check with the real expo-router: the panel lives in a tab, the emergency route is
// pushed on the root Stack above it (Home tabs, then the `scan` camera route, then emergency), and the auto-return countdown must pause until the user comes back.
import { Stack, Tabs } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import EmergencyContactRoute from '../../../app/emergency/[historyId]';
import type { ScanResult } from '../../../src/domain/types';
import { ScanResultPanel } from '../../../src/features/scan-result/ScanResultPanel';
import { useAppSettings } from '../../../src/settings/settingsStore';
import { getById } from '../../../src/storage/historyRepository';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';

jest.mock('../../../src/feedback/scanFeedback', () => ({
  playScanFeedback: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));
jest.mock('../../../src/storage/historyRepository', () => ({ getById: jest.fn() }));
jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useMidnightResetSubscription: jest.fn(),
}));

const HISTORY_ID = 'history-entry-1';
const VALID_SCAN_RESULT: ScanResult = {
  status: 'valid',
  source: 'online',
  qrId: 'qr-id-under-test',
  riderName: 'Alex Morgan',
  clubName: 'Pine Ridge Club',
  emergencyContact: { name: 'Jamie Morgan', phone: '+1 202 555 0142' },
  scannedAt: '2026-12-16T10:00:00.000Z',
};

const onScanNext = jest.fn();
const onReturnHome = jest.fn();

function RootLayout() {
  return (
    <ThemeProvider>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="scan" />
        <Stack.Screen name="emergency/[historyId]" />
      </Stack>
    </ThemeProvider>
  );
}

function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
    </Tabs>
  );
}

function HomeStub() {
  return null;
}

function ScanRouteWithResult() {
  return (
    <ScanResultPanel
      scanResult={VALID_SCAN_RESULT}
      historyId={HISTORY_ID}
      onScanNext={onScanNext}
      onReturnHome={onReturnHome}
    />
  );
}

async function advanceSeconds(seconds: number) {
  await act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  useAppSettings.getState().updateSetting('themePreference', 'light');
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  jest.mocked(getById).mockResolvedValue({ ...VALID_SCAN_RESULT, id: HISTORY_ID });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('pauses the auto-return countdown while the emergency route is open and restarts it on return', async () => {
  await renderRouter(
    {
      _layout: RootLayout,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/index': HomeStub,
      scan: ScanRouteWithResult,
      'emergency/[historyId]': EmergencyContactRoute,
    },
    { initialUrl: '/scan' },
  );
  await advanceSeconds(1);
  await fireEvent.press(screen.getByTestId('scan-result-emergency-contact'));
  expect(screen).toHavePathname(`/emergency/${HISTORY_ID}`);
  expect(await screen.findByText('Jamie Morgan')).toBeOnTheScreen();

  await advanceSeconds(60);
  expect(onReturnHome).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId('emergency-back'));
  expect(screen).toHavePathname('/scan');
  // Back restarts from the full 10 s.
  await advanceSeconds(9);
  expect(onReturnHome).not.toHaveBeenCalled();
  await advanceSeconds(1);
  expect(onReturnHome).toHaveBeenCalledTimes(1);
  expect(onScanNext).not.toHaveBeenCalled();
});
