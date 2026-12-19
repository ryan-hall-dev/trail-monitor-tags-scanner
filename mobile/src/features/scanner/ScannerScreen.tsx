// The camera screen, the full-screen `/scan` route (DESIGN.md "Camera screen", mockups/scanner.png):
// club name, online/offline, last sync time and the manual sync button (the header's
// ConnectivityPill), the Home button, the scan frame and the torch. Today's count lives on Home.
// No manual entry and no pending-upload UI (both removed for V1). A result covers everything under
// the header.
//
// The camera only runs while the screen is focused. After 8 s without a decode a damaged-tag hint
// shows; after 60 s idle the screen returns to Home (useCameraIdleTimers). Camera states:
// permission undetermined (request), denied (Open Settings), no camera (Simulator: empty state,
// the rest of the screen still renders).
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useRosterSync } from '../../app-shell/AppShellProvider';
import { Button } from '../../components/Button';
import { ConnectivityPill } from '../../components/ConnectivityPill';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { prepareScanFeedbackSounds } from '../../feedback/scanFeedback';
import { logger } from '../../logging/logger';
import {
  selectClubName,
  selectIsOnline,
  selectRosterSyncStatus,
  useSessionStore,
} from '../../session/sessionStore';
import { useAppSettings } from '../../settings/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { PRESSED_OPACITY, RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '../../theme/tokens';
import { ScanResultPanel } from '../scan-result/ScanResultPanel';
import { checkIsCameraAvailable } from './cameraAvailability';
import { useCameraIdleTimers } from './useCameraIdleTimers';
import { useScanFlow } from './useScanFlow';

export const SCANNER_KEEP_AWAKE_TAG = 'trail-monitor-tags-scanner';
export const SCAN_FRAME_TEST_ID = 'scan-frame';
export const SCANNER_HOME_BUTTON_TEST_ID = 'scanner-home-button';
export const SCAN_HINT_TEST_ID = 'scan-hint';
export const SCAN_RESULT_OVERLAY_TEST_ID = 'scan-result-overlay';
export const SCANNER_CONTENT_TEST_ID = 'scanner-content';
export const SCANNER_SCREEN_TITLE = 'Scan';
export const DAMAGED_TAG_HINT_MESSAGE = "Can't read the tag? It may be damaged. Ask the club.";
export const VERIFICATION_FAILED_MESSAGE = 'Unable to verify this tag. Try scanning it again.';
export const CHECKING_TAG_MESSAGE = 'Checking tag…';
export const SCAN_STATUS_MESSAGE_TEST_ID = 'scan-status-message';

const TORCH_BUTTON_SIZE = 56;
const TORCH_ICON_SIZE = 28;
const SCAN_FRAME_CORNER_LENGTH = 36;
const SCAN_FRAME_CORNER_THICKNESS = 4;
const SCAN_FRAME_SIZE_PERCENT = '65%';

export interface ScannerScreenProps {
  /** False while another screen covers this one (e.g. Emergency details): the camera (and torch, keep-awake) stop. */
  isScreenFocused: boolean;
}

// Mounted only while the screen should stay on, so the hook's cleanup releases it.
function KeepScreenAwake() {
  useKeepAwake(SCANNER_KEEP_AWAKE_TAG);
  return null;
}

function ScanFrame() {
  const { colors } = useTheme();
  const cornerStyle = { borderColor: colors.scannerFrame };
  return (
    <View
      testID={SCAN_FRAME_TEST_ID}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.scanFrameContainer}
    >
      <View style={styles.scanFrame}>
        <View style={[styles.scanFrameCorner, styles.topLeftCorner, cornerStyle]} />
        <View style={[styles.scanFrameCorner, styles.topRightCorner, cornerStyle]} />
        <View style={[styles.scanFrameCorner, styles.bottomLeftCorner, cornerStyle]} />
        <View style={[styles.scanFrameCorner, styles.bottomRightCorner, cornerStyle]} />
      </View>
    </View>
  );
}

function CameraMessage({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.cameraMessage}>
      <Icon name="camera-outline" size={40} color={colors.textSecondary} />
      <Text style={[styles.cameraMessageTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.cameraMessageDescription, { color: colors.textSecondary }]}>
        {description}
      </Text>
      {action}
    </View>
  );
}

function openDeviceSettings() {
  Linking.openSettings().catch((openSettingsError: unknown) => {
    logger.warn('scanner.open_settings_failed', { error: openSettingsError });
  });
}

export function ScannerScreen({ isScreenFocused }: ScannerScreenProps) {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  const isOnline = useSessionStore(selectIsOnline);
  const rosterSyncStatus = useSessionStore(selectRosterSyncStatus);
  const keepAwakeEnabled = useAppSettings((settings) => settings.keepAwakeEnabled);
  const soundEnabled = useAppSettings((settings) => settings.soundEnabled);
  const rosterSync = useRosterSync();
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [isCameraAvailable, setIsCameraAvailable] = useState<boolean | undefined>(undefined);
  const [isTorchOn, setIsTorchOn] = useState(false);
  const { scanFlowPhase, isVerificationFailureShown, handleScannedPayload, resumeScanning } =
    useScanFlow();

  useEffect(() => {
    let isCurrent = true;
    void checkIsCameraAvailable().then((isAvailable) => {
      if (isCurrent) setIsCameraAvailable(isAvailable);
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  // Preloads the result sounds so the first result plays without a delay (the panel plays them).
  useEffect(() => {
    if (soundEnabled) void prepareScanFeedbackSounds();
  }, [soundEnabled]);

  const syncRosterNow = () => {
    void rosterSync.syncNow('manual');
  };

  const isCameraLive =
    isScreenFocused && isCameraAvailable === true && cameraPermission?.granted === true;
  const isAcceptingScans = scanFlowPhase.kind === 'ready';
  const isShowingResult = scanFlowPhase.kind === 'showing_result';

  // dismissTo pops `scan` (replace would leave two Homes in the stack). Used by the Home button,
  // the result's Home / timeout and the idle return.
  const returnToHome = useCallback(() => router.dismissTo('/'), []);
  // The timers restart themselves when the phase returns to `ready` (result closed, Next Scan).
  const { isHintVisible, notifyDecoded, notifyActivity } = useCameraIdleTimers({
    isActive: isCameraLive && isAcceptingScans,
    onIdleTimeout: returnToHome,
  });

  // The torch goes out with the camera (screen unfocused, permission loss); it never comes back on alone.
  // Adjusted during render (React's "storing information from previous renders" pattern).
  const [wasCameraLive, setWasCameraLive] = useState(isCameraLive);
  if (wasCameraLive !== isCameraLive) {
    setWasCameraLive(isCameraLive);
    if (!isCameraLive) setIsTorchOn(false);
  }

  const renderCameraArea = () => {
    if (isCameraAvailable === false) {
      return (
        <CameraMessage
          title="No camera available"
          description="This device has no camera, so tags can't be scanned here."
        />
      );
    }
    if (isCameraAvailable === undefined || cameraPermission === null) {
      return <ActivityIndicator style={styles.cameraLoading} color={colors.accent} />;
    }
    if (!cameraPermission.granted) {
      return cameraPermission.canAskAgain ? (
        <CameraMessage
          title="Camera access needed"
          description="Trail Monitor Tags uses the camera to scan rider tags."
          action={
            <Button
              label="Allow camera"
              leadingIconName="camera-outline"
              onPress={() => {
                requestCameraPermission().catch((permissionError: unknown) => {
                  logger.warn('scanner.camera_permission_request_failed', {
                    error: permissionError,
                  });
                });
              }}
            />
          }
        />
      ) : (
        <CameraMessage
          title="Camera access is off"
          description="Turn on camera access for Trail Monitor Tags in Settings to scan rider tags."
          action={<Button label="Open Settings" onPress={openDeviceSettings} />}
        />
      );
    }
    if (!isCameraLive) return null;
    return (
      <>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={
            isAcceptingScans
              ? (scanned) => {
                  notifyDecoded();
                  handleScannedPayload(scanned.data);
                }
              : undefined
          }
          enableTorch={isTorchOn}
          onMountError={(mountError) => {
            logger.warn('scanner.camera_mount_failed', { error: mountError });
            setIsCameraAvailable(false);
          }}
        />
        <ScanFrame />
      </>
    );
  };

  // The "Checking tag…" / failure / damaged-tag hint message. Announced explicitly because iOS ignores live regions
  // and role=alert; on a solid header-colour box (not the camera scrim) so it stays readable in
  // sunlight (onHeader on headerBackground: 10.79:1).
  const isShowingHint =
    scanFlowPhase.kind !== 'verifying' && !isVerificationFailureShown && isHintVisible;
  const scanStatusMessageText =
    scanFlowPhase.kind === 'verifying'
      ? CHECKING_TAG_MESSAGE
      : isVerificationFailureShown
        ? VERIFICATION_FAILED_MESSAGE
        : isShowingHint
          ? DAMAGED_TAG_HINT_MESSAGE
          : null;

  useEffect(() => {
    if (scanStatusMessageText !== null) {
      AccessibilityInfo.announceForAccessibility(scanStatusMessageText);
    }
  }, [scanStatusMessageText]);

  const scanStatusMessage =
    scanStatusMessageText === null ? null : (
      <View
        testID={isShowingHint ? SCAN_HINT_TEST_ID : SCAN_STATUS_MESSAGE_TEST_ID}
        style={[styles.scanStatus, { backgroundColor: colors.headerBackground }]}
      >
        {scanFlowPhase.kind === 'verifying' ? (
          <ActivityIndicator color={colors.onHeader} />
        ) : (
          <Icon name="alert-circle-outline" size={20} color={colors.onHeader} />
        )}
        <Text style={[styles.scanStatusText, { color: colors.onHeader }]}>
          {scanStatusMessageText}
        </Text>
      </View>
    );

  return (
    <View
      style={[styles.screen, { backgroundColor: colors.background }]}
      // Capture phase: any touch on the screen (even handled by a child) counts as activity.
      onTouchStartCapture={notifyActivity}
    >
      {/* The brand header stays above a result too (DESIGN.md "Result panel": header first), so
          the panel starts below the status bar and safe area. */}
      <ScreenHeader
        clubName={clubName}
        accessory={
          <ConnectivityPill
            isOnline={isOnline}
            lastSyncedAt={rosterSyncStatus.lastSyncedAt}
            rosterValidUntil={rosterSyncStatus.rosterValidUntil}
            hasLastSyncFailed={rosterSyncStatus.lastErrorKind !== undefined}
            onSyncPress={syncRosterNow}
            isSyncing={rosterSyncStatus.state === 'syncing'}
          />
        }
      />
      <View style={styles.screen}>
        {/* While a result shows, VoiceOver must not reach the scanner behind the overlay. */}
        <View
          testID={SCANNER_CONTENT_TEST_ID}
          style={styles.screen}
          accessibilityElementsHidden={isShowingResult}
          importantForAccessibility={isShowingResult ? 'no-hide-descendants' : 'auto'}
        >
          {/* Screen title for VoiceOver only: the approved layout has no visible title. */}
          <Text accessibilityRole="header" style={styles.screenReaderOnlyTitle}>
            {SCANNER_SCREEN_TITLE}
          </Text>
          <View style={styles.homeButtonRow}>
            <Button
              testID={SCANNER_HOME_BUTTON_TEST_ID}
              label="Home"
              variant="secondary"
              leadingIconName="home-outline"
              onPress={returnToHome}
            />
          </View>
          <View
            style={[
              styles.cameraArea,
              { backgroundColor: isCameraLive ? colors.overlayScrim : colors.surface },
              { borderColor: isCameraLive ? colors.scannerFrame : colors.border },
            ]}
          >
            {renderCameraArea()}
            {scanStatusMessage}
            {isCameraLive && (
              <Pressable
                onPress={() => {
                  notifyActivity();
                  setIsTorchOn((wasTorchOn) => !wasTorchOn);
                }}
                accessibilityRole="switch"
                accessibilityLabel="Torch"
                accessibilityState={{ checked: isTorchOn }}
                style={({ pressed }) => [
                  styles.torchButton,
                  { backgroundColor: colors.headerBackground, borderColor: colors.scannerFrame },
                  pressed && styles.pressed,
                ]}
              >
                <Icon
                  name={isTorchOn ? 'flashlight' : 'flashlight-outline'}
                  size={TORCH_ICON_SIZE}
                  color={colors.onHeader}
                />
              </Pressable>
            )}
          </View>
        </View>
        {/* Covers only the area under the header; VoiceOver stays inside it (the header, with
            the connectivity pill and manual sync, remains reachable above it). */}
        {isShowingResult && (
          <View
            testID={SCAN_RESULT_OVERLAY_TEST_ID}
            accessibilityViewIsModal
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
          >
            <ScanResultPanel
              scanResult={scanFlowPhase.verifiedScan.scanResult}
              historyId={scanFlowPhase.verifiedScan.historyId}
              onScanNext={resumeScanning}
              onReturnHome={returnToHome}
              onSyncNow={syncRosterNow}
              rosterLastSyncedAt={rosterSyncStatus.lastSyncedAt}
            />
          </View>
        )}
      </View>
      {keepAwakeEnabled && isScreenFocused && <KeepScreenAwake />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  screenReaderOnlyTitle: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    color: 'transparent',
  },
  cameraArea: {
    flex: 1,
    margin: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 2,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  cameraLoading: {
    alignSelf: 'center',
  },
  cameraMessage: {
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.lg,
  },
  cameraMessageTitle: {
    ...TYPOGRAPHY.section,
    textAlign: 'center',
  },
  cameraMessageDescription: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  scanFrameContainer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFrame: {
    width: SCAN_FRAME_SIZE_PERCENT,
    aspectRatio: 1,
  },
  scanFrameCorner: {
    position: 'absolute',
    width: SCAN_FRAME_CORNER_LENGTH,
    height: SCAN_FRAME_CORNER_LENGTH,
  },
  topLeftCorner: {
    top: 0,
    left: 0,
    borderTopWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderLeftWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderTopLeftRadius: RADIUS.button,
  },
  topRightCorner: {
    top: 0,
    right: 0,
    borderTopWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderRightWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderTopRightRadius: RADIUS.button,
  },
  bottomLeftCorner: {
    bottom: 0,
    left: 0,
    borderBottomWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderLeftWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderBottomLeftRadius: RADIUS.button,
  },
  bottomRightCorner: {
    bottom: 0,
    right: 0,
    borderBottomWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderRightWidth: SCAN_FRAME_CORNER_THICKNESS,
    borderBottomRightRadius: RADIUS.button,
  },
  scanStatus: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
    right: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    padding: SPACING.md,
    borderRadius: RADIUS.button,
  },
  scanStatusText: {
    ...TYPOGRAPHY.bodyStrong,
    flexShrink: 1,
  },
  torchButton: {
    position: 'absolute',
    right: SPACING.md,
    bottom: SPACING.md,
    width: TORCH_BUTTON_SIZE,
    height: TORCH_BUTTON_SIZE,
    minWidth: TOUCH_TARGET.minimum,
    minHeight: TOUCH_TARGET.minimum,
    borderRadius: RADIUS.iconDisc,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
  homeButtonRow: {
    alignSelf: 'flex-start',
    marginHorizontal: SPACING.screenHorizontal,
    marginTop: SPACING.sm,
  },
});
