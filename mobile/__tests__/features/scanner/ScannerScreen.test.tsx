// The camera screen: its elements (Home button instead of the count), camera states, torch,
// keep-awake, the scan pipeline (duplicate filter → recordAppActivity → verifyScan → result panel)
// incl. its error handling, the damaged-tag hint, the 60 s idle return and the `/scan` route's
// navigation. The result panel is replaced by a stand-in exposing its callbacks.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { CameraView } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import type { ReactElement } from 'react';
import { Stack, router } from 'expo-router';
import {
  act as routerAct,
  fireEvent as routerFireEvent,
  renderRouter,
  screen as routerScreen,
} from 'expo-router/testing-library';
import { AccessibilityInfo, Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import ScanRoute from '../../../app/scan';
import { DeviceRevokedError, RequestCancelledError } from '../../../src/api/errors';
import type { ScanResult, ScanStatus } from '../../../src/domain/types';
import {
  CHECKING_TAG_MESSAGE,
  SCAN_FRAME_TEST_ID,
  SCAN_STATUS_MESSAGE_TEST_ID,
  SCAN_RESULT_OVERLAY_TEST_ID,
  SCANNER_CONTENT_TEST_ID,
  SCANNER_KEEP_AWAKE_TAG,
  ScannerScreen,
  DAMAGED_TAG_HINT_MESSAGE,
  SCAN_HINT_TEST_ID,
  SCANNER_HOME_BUTTON_TEST_ID,
  VERIFICATION_FAILED_MESSAGE,
} from '../../../src/features/scanner/ScannerScreen';
import {
  CAMERA_HINT_SECONDS,
  CAMERA_IDLE_RETURN_SECONDS,
} from '../../../src/features/scanner/useCameraIdleTimers';
import { checkIsCameraAvailable } from '../../../src/features/scanner/cameraAvailability';
import { emitSimulatedScan } from '../../../src/features/scanner/simulateScanBus';
import { createDuplicateScanFilter } from '../../../src/scan/duplicateFilter';
import { StaleScanSessionError, verifyScan } from '../../../src/scan/verifyScan';
import { recordAppActivity } from '../../../src/session/appLock';
import { getAuthenticationCredentials, wipeDevice } from '../../../src/session/deviceSession';
import { resetSessionStoreForTests, sessionStore } from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage, useAppSettings } from '../../../src/settings/settingsStore';
import { CAMERA_VIEW_TEST_ID, cameraMock } from '../../../test-support/cameraMock';
import { pinDateOnly } from '../../../test-support/pinDateOnly';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';
import { SEMANTIC_COLORS } from '../../../src/theme/tokens';
import { renderWithTheme, TEST_SAFE_AREA_METRICS } from '../../components/renderWithTheme';

const mockSyncNow = jest.fn(() => Promise.resolve('synced'));
const mockApiClient = { marker: 'scanner-test-api-client' };
const mockShouldIgnoreDuplicateScan = jest.fn();
const mockAllowPayloadAgain = jest.fn();

jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useRosterSync: () => ({ syncNow: mockSyncNow }),
}));
jest.mock('../../../src/features/scan-result/ScanResultPanel', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  return {
    ScanResultPanel: (props: {
      scanResult: ScanResult;
      historyId: string;
      onScanNext: () => void;
      onReturnHome: () => void;
      onSyncNow?: () => void;
      rosterLastSyncedAt?: string;
    }) => (
      <View testID="mock-scan-result-panel">
        <Text>{`Roster last synced ${props.rosterLastSyncedAt ?? 'never'}`}</Text>
        <Text>{`Result ${props.scanResult.status} ${props.historyId}`}</Text>
        <Pressable accessibilityRole="button" onPress={props.onScanNext}>
          <Text>Next Scan</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={props.onReturnHome}>
          <Text>Return home from result</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={props.onSyncNow}>
          <Text>Sync now from result</Text>
        </Pressable>
      </View>
    ),
  };
});
jest.mock('expo-camera', () => {
  const { cameraModuleMock } = jest.requireActual('../../../test-support/cameraMock');
  return { ...cameraModuleMock, CameraView: jest.fn(cameraModuleMock.CameraView) };
});
jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('../../../src/features/scanner/cameraAvailability', () => ({
  checkIsCameraAvailable: jest.fn(),
}));
jest.mock('../../../src/scan/verifyScan', () => ({
  ...jest.requireActual('../../../src/scan/verifyScan'),
  verifyScan: jest.fn(),
}));
jest.mock('../../../src/scan/duplicateFilter', () => ({
  createDuplicateScanFilter: jest.fn(),
}));
jest.mock('../../../src/session/deviceSession', () => ({
  ...jest.requireActual('../../../src/session/deviceSession'),
  getAuthenticationCredentials: jest.fn(),
  wipeDevice: jest.fn(),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));
jest.mock('../../../src/api/createApiClient', () => ({
  getSharedApiClient: () => mockApiClient,
}));
jest.mock('../../../src/feedback/scanFeedback', () => ({
  prepareScanFeedbackSounds: jest.fn(() => Promise.resolve()),
}));

const verifyScanMock = jest.mocked(verifyScan);
const checkIsCameraAvailableMock = jest.mocked(checkIsCameraAvailable);
const wipeDeviceMock = jest.mocked(wipeDevice);
const recordAppActivityMock = jest.mocked(recordAppActivity);
const useKeepAwakeMock = jest.mocked(useKeepAwake);
const cameraViewMock = jest.mocked(CameraView);

const TAG_PAYLOAD = 'ab'.repeat(32);
const OTHER_TAG_PAYLOAD = 'cd'.repeat(32);
const TEST_CREDENTIALS = { scannerUuid: 'scanner-test-uuid', authenticationToken: 'test-only' };
const CLUB_NAME = 'Pine Ridge Club';
// Local times in Europe/London (pinned in jest.config.js). Only Date is faked, so the header
// words the sync as today's and the roster as still usable.
const PINNED_NOW = new Date(2026, 11, 16, 12, 0);
const LAST_SYNCED_AT = new Date(2026, 11, 16, 9, 40).toISOString();
const ROSTER_VALID_UNTIL = new Date(2026, 11, 17, 0, 0).toISOString();
const originalDemoMode = process.env.EXPO_PUBLIC_DEMO_MODE;

function buildVerifiedScan(historyId = 'history-row-1', status: ScanStatus = 'valid') {
  return {
    historyId,
    scanResult: { status, qrId: TAG_PAYLOAD, scannedAt: new Date().toISOString() },
  } as Awaited<ReturnType<typeof verifyScan>>;
}

async function renderScanner({ isScreenFocused = true } = {}) {
  const renderResult = await renderWithTheme(
    <ScannerScreen isScreenFocused={isScreenFocused} />,
    'light',
  );
  // Let the camera availability check settle.
  await act(async () => undefined);
  return renderResult;
}

// The same providers renderWithTheme uses, for rerender().
function wrapInTestProviders(ui: ReactElement) {
  return (
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>{ui}</ThemeProvider>
    </SafeAreaProvider>
  );
}

async function scanCode(payload: string) {
  await act(async () => {
    cameraMock.simulateBarcodeScanned(payload);
  });
}

function getLatestCameraViewProps() {
  const latestCall = cameraViewMock.mock.calls.at(-1);
  if (latestCall === undefined) throw new Error('CameraView was never rendered.');
  return latestCall[0];
}

beforeEach(() => {
  pinDateOnly(PINNED_NOW);
  jest.clearAllMocks();
  resetSessionStoreForTests();
  sessionStore.setState({
    activationState: 'activated',
    clubName: CLUB_NAME,
    isOnline: true,
    rosterSyncStatus: {
      state: 'idle',
      lastSyncedAt: LAST_SYNCED_AT,
      rosterValidUntil: ROSTER_VALID_UNTIL,
    },
  });
  hydrateAppSettingsFromStorage();
  useAppSettings.getState().updateSetting('keepAwakeEnabled', false);
  checkIsCameraAvailableMock.mockResolvedValue(true);
  jest.mocked(getAuthenticationCredentials).mockResolvedValue(TEST_CREDENTIALS);
  wipeDeviceMock.mockResolvedValue();
  verifyScanMock.mockResolvedValue(buildVerifiedScan());
  jest.mocked(createDuplicateScanFilter).mockImplementation(() => {
    const realDuplicateScanFilter = jest
      .requireActual<typeof import('../../../src/scan/duplicateFilter')>(
        '../../../src/scan/duplicateFilter',
      )
      .createDuplicateScanFilter();
    mockShouldIgnoreDuplicateScan.mockImplementation((payload: string, now?: Date) =>
      realDuplicateScanFilter.shouldIgnoreDuplicateScan(payload, now),
    );
    mockAllowPayloadAgain.mockImplementation((payload: string) =>
      realDuplicateScanFilter.allowPayloadAgain(payload),
    );
    return {
      shouldIgnoreDuplicateScan: mockShouldIgnoreDuplicateScan,
      allowPayloadAgain: mockAllowPayloadAgain,
    };
  });
});

afterEach(() => {
  jest.useRealTimers();
  if (originalDemoMode === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
  else process.env.EXPO_PUBLIC_DEMO_MODE = originalDemoMode;
});

describe('ScannerScreen elements', () => {
  it('shows the scanner elements (no count card)', async () => {
    await renderScanner();

    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
    expect(screen.getByLabelText('Online')).toBeOnTheScreen();
    expect(screen.getByText('Synced 09:40')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sync now. Synced 09:40' })).toBeOnTheScreen();
    expect(
      screen.getByTestId(SCAN_FRAME_TEST_ID, { includeHiddenElements: true }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: 'Torch' })).toBeOnTheScreen();
    expect(screen.getByTestId(SCANNER_HOME_BUTTON_TEST_ID)).toBeOnTheScreen();
    // The only buttons/switches are the manual sync, Home and the torch.
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('has no manual entry or pending-upload UI', async () => {
    await renderScanner();

    expect(screen.queryByText(/enter id/i)).toBeNull();
    expect(screen.queryByText(/tag id/i)).toBeNull();
    expect(screen.queryByText(/pending/i)).toBeNull();
    expect(screen.queryByText(/upload/i)).toBeNull();
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('shows Offline with the warning icon when offline', async () => {
    sessionStore.setState({ isOnline: false });
    await renderScanner();

    expect(screen.getByLabelText('Offline')).toBeOnTheScreen();
    expect(
      screen.getByTestId('connectivity-icon-offline', { includeHiddenElements: true }),
    ).toBeOnTheScreen();
  });

  it('runs a manual roster sync from the sync button', async () => {
    await renderScanner();

    await fireEvent.press(screen.getByRole('button', { name: /^Sync now/ }));

    expect(mockSyncNow).toHaveBeenCalledWith('manual');
  });

  it('has no today-count card (it lives on Home)', async () => {
    await renderScanner();
    expect(screen.queryByTestId('today-scan-count')).toBeNull();
    expect(screen.queryByText(/scans? today/)).toBeNull();
  });

  it('keeps the VoiceOver screen title', async () => {
    await renderScanner();
    expect(screen.getByRole('header', { name: 'Scan' })).toBeOnTheScreen();
  });

  it('scans only QR codes', async () => {
    await renderScanner();
    expect(getLatestCameraViewProps().barcodeScannerSettings).toEqual({ barcodeTypes: ['qr'] });
  });
});

describe('ScannerScreen camera states', () => {
  it('explains a denied permission and opens Settings', async () => {
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    cameraMock.setPermission({ current: cameraMock.buildPermissionResponse('denied') });
    await renderScanner();

    expect(screen.getByText('Camera access is off')).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA_VIEW_TEST_ID)).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Torch' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));

    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
  });

  it('asks for an undetermined permission, then shows the camera', async () => {
    cameraMock.setPermission({ current: cameraMock.buildPermissionResponse('undetermined') });
    await renderScanner();

    expect(screen.getByText('Camera access needed')).toBeOnTheScreen();
    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Allow camera' }));
    });

    expect(await screen.findByTestId(CAMERA_VIEW_TEST_ID)).toBeOnTheScreen();
  });

  it('renders cleanly with no camera (Simulator), keeping the other elements', async () => {
    checkIsCameraAvailableMock.mockResolvedValue(false);
    await renderScanner();

    expect(await screen.findByText('No camera available')).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA_VIEW_TEST_ID)).toBeNull();
    expect(screen.queryByTestId(SCAN_FRAME_TEST_ID, { includeHiddenElements: true })).toBeNull();
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
    expect(screen.getByLabelText('Online')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Sync now/ })).toBeOnTheScreen();
  });

  it('switches to the no-camera state when the preview fails to mount', async () => {
    await renderScanner();

    await act(async () => {
      getLatestCameraViewProps().onMountError?.({ message: 'no camera device' });
    });

    expect(screen.getByText('No camera available')).toBeOnTheScreen();
    expect(screen.queryByTestId(CAMERA_VIEW_TEST_ID)).toBeNull();
  });

  it('does not run the camera while the screen is not focused', async () => {
    await renderScanner({ isScreenFocused: false });
    expect(screen.queryByTestId(CAMERA_VIEW_TEST_ID)).toBeNull();
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
  });
});

describe('ScannerScreen torch', () => {
  it('toggles the torch on the camera', async () => {
    await renderScanner();
    const torchSwitch = screen.getByRole('switch', { name: 'Torch' });
    expect(torchSwitch).not.toBeChecked();
    expect(getLatestCameraViewProps().enableTorch).toBe(false);

    await fireEvent.press(torchSwitch);
    expect(screen.getByRole('switch', { name: 'Torch' })).toBeChecked();
    expect(getLatestCameraViewProps().enableTorch).toBe(true);

    await fireEvent.press(screen.getByRole('switch', { name: 'Torch' }));
    expect(getLatestCameraViewProps().enableTorch).toBe(false);
  });

  it('turns the torch off when the screen loses focus', async () => {
    const { rerender } = await renderScanner();
    await fireEvent.press(screen.getByRole('switch', { name: 'Torch' }));

    await rerender(wrapInTestProviders(<ScannerScreen isScreenFocused={false} />));
    await rerender(wrapInTestProviders(<ScannerScreen isScreenFocused />));

    expect(screen.getByRole('switch', { name: 'Torch' })).not.toBeChecked();
    expect(getLatestCameraViewProps().enableTorch).toBe(false);
  });
});

describe('ScannerScreen keep-awake', () => {
  it('keeps the screen awake when the setting is on', async () => {
    useAppSettings.getState().updateSetting('keepAwakeEnabled', true);
    await renderScanner();
    expect(useKeepAwakeMock).toHaveBeenCalledWith(SCANNER_KEEP_AWAKE_TAG);
  });

  it('does not keep the screen awake when the setting is off', async () => {
    await renderScanner();
    expect(useKeepAwakeMock).not.toHaveBeenCalled();
  });

  it('does not keep the screen awake while another screen shows', async () => {
    useAppSettings.getState().updateSetting('keepAwakeEnabled', true);
    await renderScanner({ isScreenFocused: false });
    expect(useKeepAwakeMock).not.toHaveBeenCalled();
  });
});

describe('ScannerScreen scan flow', () => {
  it('runs the duplicate filter, records activity, then verifies once with credentials', async () => {
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(mockShouldIgnoreDuplicateScan).toHaveBeenCalledWith(TAG_PAYLOAD);
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
    expect(verifyScanMock).toHaveBeenCalledTimes(1);
    expect(verifyScanMock).toHaveBeenCalledWith(
      expect.objectContaining({
        rawPayload: TAG_PAYLOAD,
        apiClient: mockApiClient,
        credentials: TEST_CREDENTIALS,
        signal: expect.any(AbortSignal),
      }),
    );
    const filterOrder = mockShouldIgnoreDuplicateScan.mock.invocationCallOrder[0] ?? Infinity;
    const activityOrder = recordAppActivityMock.mock.invocationCallOrder[0] ?? -Infinity;
    const credentialsOrder =
      jest.mocked(getAuthenticationCredentials).mock.invocationCallOrder[0] ?? -Infinity;
    const verifyOrder = verifyScanMock.mock.invocationCallOrder[0] ?? -Infinity;
    expect(filterOrder).toBeLessThan(activityOrder);
    expect(activityOrder).toBeLessThan(credentialsOrder);
    expect(credentialsOrder).toBeLessThan(verifyOrder);
    expect(verifyScanMock.mock.calls[0]?.[0].isSessionCurrent()).toBe(true);
  });

  it('reports a stale session once a wipe bumps the generation', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    const scanOptions = verifyScanMock.mock.calls[0]?.[0];

    sessionStore.setState((state) => ({ sessionGeneration: state.sessionGeneration + 1 }));

    expect(scanOptions?.isSessionCurrent()).toBe(false);
  });

  it('traps VoiceOver in the result overlay and hides the scanner behind it', async () => {
    await renderScanner();
    const scannerContent = screen.getByTestId(SCANNER_CONTENT_TEST_ID);
    expect(scannerContent.props.accessibilityElementsHidden).toBe(false);
    expect(scannerContent.props.importantForAccessibility).toBe('auto');

    await scanCode(TAG_PAYLOAD);

    expect(screen.getByTestId(SCAN_RESULT_OVERLAY_TEST_ID).props.accessibilityViewIsModal).toBe(
      true,
    );
    const hiddenScannerContent = screen.getByTestId(SCANNER_CONTENT_TEST_ID, {
      includeHiddenElements: true,
    });
    expect(hiddenScannerContent.props.accessibilityElementsHidden).toBe(true);
    expect(hiddenScannerContent.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(screen.queryByRole('switch', { name: 'Torch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next Scan' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Next Scan' }));
    expect(screen.getByTestId(SCANNER_CONTENT_TEST_ID)).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: 'Torch' })).toBeOnTheScreen();
  });

  it('keeps the brand header and connectivity pill above the result, outside the overlay', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);

    const resultOverlay = screen.getByTestId(SCAN_RESULT_OVERLAY_TEST_ID);
    expect(within(resultOverlay).getByText('Result valid history-row-1')).toBeOnTheScreen();
    // Still visible and reachable (not hidden with the scanner), and not covered by the overlay.
    expect(screen.getByLabelText('Trail Monitor Tags')).toBeOnTheScreen();
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
    expect(screen.getByLabelText('Online')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Sync now. Synced 09:40' })).toBeOnTheScreen();
    expect(within(resultOverlay).queryByText(CLUB_NAME)).toBeNull();
    expect(within(resultOverlay).queryByLabelText('Online')).toBeNull();
  });

  it('shows the result full-screen and resumes scanning on Next Scan', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);

    expect(await screen.findByText('Result valid history-row-1')).toBeOnTheScreen();
    expect(getLatestCameraViewProps().onBarcodeScanned).toBeUndefined();

    await fireEvent.press(screen.getByRole('button', { name: 'Next Scan' }));

    expect(screen.queryByTestId('mock-scan-result-panel')).toBeNull();
    verifyScanMock.mockResolvedValue(buildVerifiedScan('history-row-2'));
    await scanCode(OTHER_TAG_PAYLOAD);
    expect(await screen.findByText('Result valid history-row-2')).toBeOnTheScreen();
    expect(verifyScanMock).toHaveBeenCalledTimes(2);
  });

  it("wires the result's Sync now to a manual roster sync", async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);

    await fireEvent.press(await screen.findByRole('button', { name: 'Sync now from result' }));

    expect(mockSyncNow).toHaveBeenCalledWith('manual');
  });

  it('ignores the same code scanned again within 10 s', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    await fireEvent.press(await screen.findByRole('button', { name: 'Next Scan' }));

    await scanCode(`${TAG_PAYLOAD}\n`);

    expect(verifyScanMock).toHaveBeenCalledTimes(1);
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mock-scan-result-panel')).toBeNull();
  });

  it('stops accepting codes while a lookup is in flight and shows a loading state', async () => {
    verifyScanMock.mockReturnValue(new Promise(() => undefined));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(screen.getByText('Checking tag…')).toBeOnTheScreen();
    expect(getLatestCameraViewProps().onBarcodeScanned).toBeUndefined();
    expect(() => cameraMock.simulateBarcodeScanned(OTHER_TAG_PAYLOAD)).toThrow();
    expect(verifyScanMock).toHaveBeenCalledTimes(1);
  });

  it('wipes the device as revoked when the backend rejects it', async () => {
    verifyScanMock.mockRejectedValue(new DeviceRevokedError('lookup', 401));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(wipeDeviceMock).toHaveBeenCalledWith('revoked');
    expect(screen.queryByTestId('mock-scan-result-panel')).toBeNull();
    expect(getLatestCameraViewProps().onBarcodeScanned).toBeUndefined();
  });

  it('does not crash when the revocation wipe itself fails', async () => {
    verifyScanMock.mockRejectedValue(new DeviceRevokedError('lookup', 401));
    wipeDeviceMock.mockRejectedValue(new Error('keychain busy'));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(wipeDeviceMock).toHaveBeenCalledWith('revoked');
    expect(screen.getByText(CLUB_NAME)).toBeOnTheScreen();
  });

  it.each([
    ['a stale session', new StaleScanSessionError()],
    ['a cancelled request', new RequestCancelledError('lookup')],
  ])('drops %s silently and keeps scanning', async (_description, scanError) => {
    verifyScanMock.mockRejectedValue(scanError);
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(screen.queryByText(VERIFICATION_FAILED_MESSAGE)).toBeNull();
    expect(screen.queryByTestId('mock-scan-result-panel')).toBeNull();
    expect(wipeDeviceMock).not.toHaveBeenCalled();
    expect(getLatestCameraViewProps().onBarcodeScanned).toEqual(expect.any(Function));
  });

  it('shows a safe Unable to verify message on an unexpected error and keeps scanning', async () => {
    verifyScanMock.mockRejectedValueOnce(new Error('disk I/O error'));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(screen.getByText(VERIFICATION_FAILED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByText(/disk/)).toBeNull();
    expect(wipeDeviceMock).not.toHaveBeenCalled();

    await scanCode(OTHER_TAG_PAYLOAD);
    expect(await screen.findByText('Result valid history-row-1')).toBeOnTheScreen();
    expect(screen.queryByText(VERIFICATION_FAILED_MESSAGE)).toBeNull();
  });

  it('shows the safe message when credentials cannot be read', async () => {
    jest.mocked(getAuthenticationCredentials).mockRejectedValue(new Error('no credentials'));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(screen.getByText(VERIFICATION_FAILED_MESSAGE)).toBeOnTheScreen();
    expect(verifyScanMock).not.toHaveBeenCalled();
  });

  it('cancels the in-flight lookup on unmount', async () => {
    let capturedSignal: AbortSignal | undefined;
    verifyScanMock.mockImplementation(
      (options) =>
        new Promise((_resolve, reject) => {
          capturedSignal = options.signal;
          options.signal?.addEventListener('abort', () =>
            reject(new RequestCancelledError('lookup')),
          );
        }),
    );
    const { unmount } = await renderScanner();
    await scanCode(TAG_PAYLOAD);
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      unmount();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(wipeDeviceMock).not.toHaveBeenCalled();
  });
});

describe('ScannerScreen retrying the same tag (duplicate filter)', () => {
  it('accepts the same tag again at once after an unexpected verification failure', async () => {
    verifyScanMock.mockRejectedValueOnce(new Error('disk I/O error'));
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    expect(screen.getByText(VERIFICATION_FAILED_MESSAGE)).toBeOnTheScreen();

    await scanCode(TAG_PAYLOAD);

    expect(verifyScanMock).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Result valid history-row-1')).toBeOnTheScreen();
  });

  it('accepts the same tag again after a silently dropped (cancelled) lookup', async () => {
    verifyScanMock.mockRejectedValueOnce(new RequestCancelledError('lookup'));
    await renderScanner();
    await scanCode(TAG_PAYLOAD);

    await scanCode(TAG_PAYLOAD);

    expect(verifyScanMock).toHaveBeenCalledTimes(2);
  });

  it('accepts the same tag again after Next Scan on an Unable to verify result', async () => {
    verifyScanMock.mockResolvedValueOnce(buildVerifiedScan('history-row-1', 'unable_to_verify'));
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    await fireEvent.press(await screen.findByRole('button', { name: 'Next Scan' }));

    verifyScanMock.mockResolvedValueOnce(buildVerifiedScan('history-row-2'));
    await scanCode(TAG_PAYLOAD);

    expect(verifyScanMock).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Result valid history-row-2')).toBeOnTheScreen();
  });

  it.each<ScanStatus>(['invalid_qr', 'expired', 'revoked'])(
    'still ignores the same tag for 10 s after Next Scan on a %s result',
    async (status) => {
      verifyScanMock.mockResolvedValueOnce(buildVerifiedScan('history-row-1', status));
      await renderScanner();
      await scanCode(TAG_PAYLOAD);
      await fireEvent.press(await screen.findByRole('button', { name: 'Next Scan' }));
      await scanCode(TAG_PAYLOAD);

      expect(verifyScanMock).toHaveBeenCalledTimes(1);
    },
  );

  it('frees an Unable to verify tag as soon as the result shows (covers Sync now)', async () => {
    verifyScanMock.mockResolvedValueOnce(buildVerifiedScan('history-row-1', 'unable_to_verify'));
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    await screen.findByText('Result unable_to_verify history-row-1');

    expect(mockAllowPayloadAgain).toHaveBeenCalledWith(TAG_PAYLOAD);
    await fireEvent.press(screen.getByRole('button', { name: 'Sync now from result' }));
    expect(mockSyncNow).toHaveBeenCalledWith('manual');
  });

  it('still ignores the same tag for 10 s after a Valid result (Next Scan or auto-reset)', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    await fireEvent.press(await screen.findByRole('button', { name: 'Next Scan' }));

    await scanCode(TAG_PAYLOAD);

    expect(mockAllowPayloadAgain).not.toHaveBeenCalled();
    expect(verifyScanMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mock-scan-result-panel')).toBeNull();
  });
});

describe('ScannerScreen status messages', () => {
  let announceForAccessibilitySpy: jest.SpyInstance;

  beforeEach(() => {
    announceForAccessibilitySpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    announceForAccessibilitySpy.mockRestore();
  });

  it('announces "Checking tag…" once while a lookup runs, on the solid header colour', async () => {
    verifyScanMock.mockReturnValue(new Promise(() => undefined));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(CHECKING_TAG_MESSAGE);
    const statusMessage = screen.getByTestId(SCAN_STATUS_MESSAGE_TEST_ID);
    // The solid header colour, never the translucent camera scrim.
    expect(statusMessage).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS.light.headerBackground,
    });
    expect(statusMessage.props.accessibilityLiveRegion).toBeUndefined();
  });

  it('announces the failure message when verification fails', async () => {
    verifyScanMock.mockRejectedValueOnce(new Error('disk I/O error'));
    await renderScanner();

    await scanCode(TAG_PAYLOAD);

    expect(announceForAccessibilitySpy).toHaveBeenLastCalledWith(VERIFICATION_FAILED_MESSAGE);
    expect(screen.getByTestId(SCAN_STATUS_MESSAGE_TEST_ID)).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS.light.headerBackground,
    });
  });

  it('uses the solid header colour in dark mode too', async () => {
    verifyScanMock.mockReturnValue(new Promise(() => undefined));
    await renderWithTheme(<ScannerScreen isScreenFocused />, 'dark');
    await act(async () => undefined);

    await scanCode(TAG_PAYLOAD);

    expect(screen.getByTestId(SCAN_STATUS_MESSAGE_TEST_ID)).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS.dark.headerBackground,
    });
  });

  it('announces nothing while idle', async () => {
    await renderScanner();
    expect(announceForAccessibilitySpy).not.toHaveBeenCalled();
  });
});

describe('ScannerScreen result panel props', () => {
  it("passes the session's last roster sync to the panel", async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    expect(await screen.findByText(`Roster last synced ${LAST_SYNCED_AT}`)).toBeOnTheScreen();
  });
});

describe('ScannerScreen demo simulate-scan', () => {
  it('feeds a simulated scan into the same pipeline in demo mode', async () => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
    await renderScanner();

    await act(async () => {
      expect(emitSimulatedScan(TAG_PAYLOAD)).toBe(true);
    });

    expect(mockShouldIgnoreDuplicateScan).toHaveBeenCalledWith(TAG_PAYLOAD);
    expect(recordAppActivityMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Result valid history-row-1')).toBeOnTheScreen();
  });

  it('does not subscribe outside demo mode', async () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    await renderScanner();

    expect(emitSimulatedScan(TAG_PAYLOAD)).toBe(false);
    expect(verifyScanMock).not.toHaveBeenCalled();
  });
});

// Timers are faked (Date too) but promises and microtasks stay real, so async rendering settles.
function useFakeTimersKeepingMicrotasks() {
  jest.useFakeTimers({
    now: PINNED_NOW,
    doNotFake: [
      'nextTick',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'performance',
    ],
  });
}

async function advanceSeconds(seconds: number) {
  await act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });
}

describe('ScannerScreen damaged-tag hint', () => {
  let announceForAccessibilitySpy: jest.SpyInstance;

  beforeEach(() => {
    useFakeTimersKeepingMicrotasks();
    announceForAccessibilitySpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the hint after 8 s without a decode, in the status box style, announced once', async () => {
    await renderScanner();
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();

    await advanceSeconds(1);

    const hint = screen.getByTestId(SCAN_HINT_TEST_ID);
    expect(
      within(hint).getByText("Can't read the tag? It may be damaged. Ask the club."),
    ).toBeOnTheScreen();
    expect(DAMAGED_TAG_HINT_MESSAGE).toBe("Can't read the tag? It may be damaged. Ask the club.");
    expect(hint).toHaveStyle({ backgroundColor: SEMANTIC_COLORS.light.headerBackground });
    await advanceSeconds(5);
    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(DAMAGED_TAG_HINT_MESSAGE);
  });

  it('clears on the next decode and starts counting again', async () => {
    await renderScanner();
    await advanceSeconds(CAMERA_HINT_SECONDS);
    expect(screen.getByTestId(SCAN_HINT_TEST_ID)).toBeOnTheScreen();

    await scanCode(TAG_PAYLOAD);
    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();
  });

  it('does not run while a result shows, and restarts from zero after Next Scan', async () => {
    await renderScanner();
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    await scanCode(TAG_PAYLOAD);
    await advanceSeconds(CAMERA_HINT_SECONDS * 2);
    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Next Scan' }));
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();
    await advanceSeconds(1);
    expect(screen.getByTestId(SCAN_HINT_TEST_ID)).toBeOnTheScreen();
  });

  it('counts a duplicate-filtered repeat as a decode', async () => {
    await renderScanner();
    await scanCode(TAG_PAYLOAD);
    await fireEvent.press(await screen.findByRole('button', { name: 'Next Scan' }));
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);

    await scanCode(TAG_PAYLOAD);
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);

    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();
    expect(verifyScanMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the camera is unavailable', () => checkIsCameraAvailableMock.mockResolvedValue(false), true],
    [
      'the permission is denied',
      () => cameraMock.setPermission({ current: cameraMock.buildPermissionResponse('denied') }),
      true,
    ],
    [
      'the permission is undetermined',
      () =>
        cameraMock.setPermission({ current: cameraMock.buildPermissionResponse('undetermined') }),
      true,
    ],
    ['the screen is not focused', () => undefined, false],
  ])('never shows the hint while %s', async (_description, arrange, isScreenFocused) => {
    arrange();
    await renderScanner({ isScreenFocused });

    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - 1);

    expect(screen.queryByTestId(SCAN_HINT_TEST_ID)).toBeNull();
  });
});

describe('ScannerScreen /scan route navigation', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  let isScreenReaderOn = false;

  function RootLayout() {
    return (
      <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
        <ThemeProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  async function openScanFromHome() {
    await renderRouter(
      { _layout: RootLayout, index: () => null, scan: ScanRoute },
      { initialUrl: '/' },
    );
    await routerAct(async () => router.navigate('/scan'));
    await routerAct(async () => undefined);
    expect(routerScreen).toHavePathname('/scan');
  }

  beforeEach(() => {
    useFakeTimersKeepingMicrotasks();
    isScreenReaderOn = false;
    jest
      .spyOn(AccessibilityInfo, 'isScreenReaderEnabled')
      .mockImplementation(() => Promise.resolve(isScreenReaderOn));
  });

  it('the Home button pops the camera: Home is the only entry left', async () => {
    await openScanFromHome();

    await routerFireEvent.press(routerScreen.getByTestId(SCANNER_HOME_BUTTON_TEST_ID));

    expect(routerScreen).toHavePathname('/');
    expect(router.canGoBack()).toBe(false);
  });

  it('the result panel Home button returns Home with no stacked Homes', async () => {
    await openScanFromHome();
    await routerAct(async () => {
      cameraMock.simulateBarcodeScanned(TAG_PAYLOAD);
    });

    await routerFireEvent.press(
      await routerScreen.findByRole('button', { name: 'Return home from result' }),
    );

    expect(routerScreen).toHavePathname('/');
    expect(router.canGoBack()).toBe(false);
  });

  it('returns Home after 60 s idle with no stacked Homes', async () => {
    await openScanFromHome();

    await routerAct(async () => {
      jest.advanceTimersByTime((CAMERA_IDLE_RETURN_SECONDS - 1) * 1000);
    });
    expect(routerScreen).toHavePathname('/scan');
    await routerAct(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(routerScreen).toHavePathname('/');
    expect(router.canGoBack()).toBe(false);
  });

  it('a touch or the torch restarts the 60 s idle countdown', async () => {
    await openScanFromHome();
    await routerAct(async () => {
      jest.advanceTimersByTime((CAMERA_IDLE_RETURN_SECONDS - 1) * 1000);
    });

    await routerFireEvent.press(routerScreen.getByRole('switch', { name: 'Torch' }));
    await routerAct(async () => {
      jest.advanceTimersByTime((CAMERA_IDLE_RETURN_SECONDS - 1) * 1000);
    });
    expect(routerScreen).toHavePathname('/scan');

    await routerFireEvent(routerScreen.getByTestId(SCANNER_CONTENT_TEST_ID), 'touchStartCapture');
    await routerAct(async () => {
      jest.advanceTimersByTime((CAMERA_IDLE_RETURN_SECONDS - 1) * 1000);
    });
    expect(routerScreen).toHavePathname('/scan');
  });

  it('does not return Home on its own while a result shows', async () => {
    await openScanFromHome();
    await routerAct(async () => {
      cameraMock.simulateBarcodeScanned(TAG_PAYLOAD);
    });
    await routerScreen.findByText('Result valid history-row-1');

    await routerAct(async () => {
      jest.advanceTimersByTime(CAMERA_IDLE_RETURN_SECONDS * 2 * 1000);
    });

    expect(routerScreen).toHavePathname('/scan');
  });

  it('a touch on the result panel does not start the idle return', async () => {
    await openScanFromHome();
    await routerAct(async () => {
      cameraMock.simulateBarcodeScanned(TAG_PAYLOAD);
    });
    await routerScreen.findByText('Result valid history-row-1');

    await routerFireEvent(routerScreen.getByTestId('mock-scan-result-panel'), 'touchStartCapture');
    await routerAct(async () => {
      jest.advanceTimersByTime(CAMERA_IDLE_RETURN_SECONDS * 2 * 1000);
    });

    expect(routerScreen).toHavePathname('/scan');
  });

  it('does not return Home on its own with a screen reader on', async () => {
    isScreenReaderOn = true;
    await openScanFromHome();

    await routerAct(async () => {
      jest.advanceTimersByTime(CAMERA_IDLE_RETURN_SECONDS * 2 * 1000);
    });

    expect(routerScreen).toHavePathname('/scan');
  });
});
