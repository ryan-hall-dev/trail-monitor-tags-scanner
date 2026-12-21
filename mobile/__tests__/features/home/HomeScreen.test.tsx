// Home: count card, sync wiring, and (with the real expo-router) Scan opens exactly one camera and
// the count reloads each time Home regains focus.
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { HomeScreen } from '../../../src/features/home/HomeScreen';
import { getTodayStats } from '../../../src/storage/historyRepository';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';

const mockSyncNow = jest.fn(() => Promise.resolve('synced'));
const mockCameraMounted = jest.fn();

jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useRosterSync: () => ({ syncNow: mockSyncNow }),
  useMidnightResetSubscription: jest.fn(),
}));
jest.mock('../../../src/storage/historyRepository', () => ({ getTodayStats: jest.fn() }));

const getTodayStatsMock = jest.mocked(getTodayStats);

function statsWithCount(totalScanCount: number) {
  return { totalScanCount } as Awaited<ReturnType<typeof getTodayStats>>;
}

function RootLayout() {
  return (
    <ThemeProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </ThemeProvider>
  );
}

function CameraStandIn() {
  useEffect(() => {
    mockCameraMounted();
  }, []);
  return <Text>Camera</Text>;
}

function ReportTagStandIn() {
  return <Text>Report a tag screen</Text>;
}

async function renderHomeInRouter() {
  return await renderRouter(
    { _layout: RootLayout, index: HomeScreen, scan: CameraStandIn, 'report-tag': ReportTagStandIn },
    { initialUrl: '/' },
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  getTodayStatsMock.mockResolvedValue(statsWithCount(3));
});

describe('HomeScreen', () => {
  it('renders the title, the Scan button and the count with its labels', async () => {
    await renderHomeInRouter();

    expect(await screen.findByText('3')).toBeTruthy();
    expect(screen.getByText('scans today')).toBeTruthy();
    expect(screen.getByLabelText('3 scans today')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Home' })).toBeTruthy();
    expect(screen.getByTestId('home-scan-button')).toBeTruthy();
    expect(screen.getByTestId('home-report-tag-button')).toBeTruthy();
    expect(screen.getByText('Report a tag')).toBeTruthy();
    expect(screen.getByTestId('today-scan-count')).toBeTruthy();
  });

  it('opens the Report a tag screen when the button is tapped', async () => {
    await renderHomeInRouter();
    await screen.findByText('3');

    await fireEvent.press(screen.getByTestId('home-report-tag-button'));

    expect(await screen.findByText('Report a tag screen')).toBeTruthy();
  });

  it('uses the singular label for one scan', async () => {
    getTodayStatsMock.mockResolvedValue(statsWithCount(1));
    await renderHomeInRouter();

    expect(await screen.findByLabelText('1 scan today')).toBeTruthy();
  });

  it('opens exactly one camera when Scan is tapped twice', async () => {
    await renderHomeInRouter();
    await screen.findByText('3');

    const scanButton = screen.getByTestId('home-scan-button');
    // The button stays mounted under /scan, so a second tap can still reach it.
    await fireEvent.press(scanButton);
    await fireEvent.press(scanButton);

    expect(await screen.findByText('Camera')).toBeTruthy();
    expect(mockCameraMounted).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Camera')).toHaveLength(1);
  });

  it('reloads the count when Home regains focus', async () => {
    await renderHomeInRouter();
    expect(await screen.findByText('3')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('home-scan-button'));
    await screen.findByText('Camera');

    getTodayStatsMock.mockResolvedValue(statsWithCount(4));
    await act(async () => {
      router.back();
    });

    expect(await screen.findByText('4')).toBeTruthy();
  });
});
