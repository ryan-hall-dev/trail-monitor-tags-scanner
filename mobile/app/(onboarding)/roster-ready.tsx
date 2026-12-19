// Onboarding step 3 (plan task 4b.1): the first roster download, the camera permission, then
// "Start scanning" ends the onboarding (the root gate moves to the tabs, landing on Home).
//
// A failed first download offers Retry plus an explicit "Continue anyway (online lookups only)":
// a marshal at a trailhead with poor signal must still be able to start, and every later sync
// trigger (foreground, network regained, every 15 min, Sync now) fills the roster in. Until then
// offline scans show Unable to verify (no roster), which fails safe.
import { useCameraPermissions } from 'expo-camera';
import { useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../src/components/Button';
import { Card, CardDivider } from '../../src/components/Card';
import { formatLocalHoursMinutes } from '../../src/components/ConnectivityPill';
import { InfoRow } from '../../src/components/InfoRow';
import { formatRosterValidUntil } from '../../src/features/onboarding/formatRosterValidUntil';
import {
  OnboardingInlineMessage,
  OnboardingStepLayout,
} from '../../src/features/onboarding/OnboardingStepLayout';
import {
  useFirstRosterSync,
  type FirstRosterSyncPhase,
} from '../../src/features/onboarding/useFirstRosterSync';
import { logger } from '../../src/logging/logger';
import {
  getSessionState,
  selectClubName,
  selectRosterSyncStatus,
  useSessionStore,
} from '../../src/session/sessionStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../src/theme/tokens';

function openAppSettings(): void {
  Linking.openSettings().catch((openSettingsError: unknown) => {
    logger.error('onboarding.open_settings_failed', { error: openSettingsError });
  });
}

const TITLE_BY_SYNC_PHASE: Record<FirstRosterSyncPhase, string> = {
  syncing: 'Downloading roster',
  synced: 'Roster ready',
  failed: 'Roster not downloaded',
};

export default function RosterReadyScreen() {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  const rosterSyncStatus = useSessionStore(selectRosterSyncStatus);
  const { syncPhase, retrySync } = useFirstRosterSync();
  const [hasChosenToContinueWithoutRoster, setHasChosenToContinueWithoutRoster] = useState(false);
  const isReadyToStartScanning = syncPhase === 'synced' || hasChosenToContinueWithoutRoster;

  return (
    <OnboardingStepLayout
      iconName="cloud-download-outline"
      title={TITLE_BY_SYNC_PHASE[syncPhase]}
      subtitle={clubName}
      actions={
        isReadyToStartScanning ? (
          <>
            <Button
              testID="start-scanning-button"
              label="Start scanning"
              leadingIconName="scan-outline"
              onPress={() => getSessionState().completeOnboarding()}
            />
            {syncPhase !== 'synced' && (
              <Button
                testID="retry-sync-button"
                variant="secondary"
                label="Retry download"
                leadingIconName="refresh"
                onPress={retrySync}
                isLoading={syncPhase === 'syncing'}
              />
            )}
          </>
        ) : (
          syncPhase === 'failed' && (
            <>
              <Button
                testID="retry-sync-button"
                label="Retry"
                leadingIconName="refresh"
                onPress={retrySync}
              />
              <Button
                testID="continue-without-roster-button"
                variant="secondary"
                label="Continue anyway (online lookups only)"
                onPress={() => setHasChosenToContinueWithoutRoster(true)}
              />
            </>
          )
        )
      }
    >
      {syncPhase === 'syncing' && (
        <View style={styles.syncing} accessible accessibilityLabel="Downloading your club’s roster">
          <ActivityIndicator color={colors.accent} />
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            Downloading your club&apos;s roster so scans also work offline.
          </Text>
        </View>
      )}
      {syncPhase === 'synced' && rosterSyncStatus.lastSyncedAt !== undefined && (
        <Card testID="roster-summary">
          <InfoRow
            label="Last sync"
            value={formatLocalHoursMinutes(rosterSyncStatus.lastSyncedAt)}
          />
          {rosterSyncStatus.rosterValidUntil !== undefined && (
            <>
              <CardDivider />
              <InfoRow
                label="Offline until"
                value={formatRosterValidUntil(rosterSyncStatus.rosterValidUntil)}
              />
            </>
          )}
        </Card>
      )}
      {syncPhase === 'failed' && (
        <OnboardingInlineMessage
          testID="roster-sync-error"
          tone="error"
          message={
            hasChosenToContinueWithoutRoster
              ? 'No offline roster yet. Scans need a connection until the roster downloads.'
              : 'Couldn’t download the roster. Check your connection and try again.'
          }
        />
      )}
      {isReadyToStartScanning && <CameraPermissionStep />}
    </OnboardingStepLayout>
  );
}

function CameraPermissionStep() {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  if (cameraPermission === null) return null;
  if (cameraPermission.granted) {
    return (
      <OnboardingInlineMessage
        testID="camera-permission-granted"
        tone="info"
        message="Camera access is on."
      />
    );
  }
  if (cameraPermission.canAskAgain) {
    return (
      <View style={styles.cameraStep}>
        <OnboardingInlineMessage
          tone="info"
          message="Allow camera access to scan rider tags. The camera is only used to read QR codes."
        />
        <Button
          testID="allow-camera-button"
          variant="secondary"
          label="Allow camera access"
          leadingIconName="camera-outline"
          onPress={() => void requestCameraPermission()}
        />
      </View>
    );
  }
  return (
    <View style={styles.cameraStep}>
      <OnboardingInlineMessage
        testID="camera-permission-denied"
        tone="error"
        message="Camera access is turned off. Turn it on in Settings to scan rider tags."
      />
      <Button
        testID="open-settings-button"
        variant="secondary"
        label="Open Settings"
        leadingIconName="settings-outline"
        onPress={openAppSettings}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  syncing: {
    alignItems: 'center',
    gap: SPACING.sm,
  },
  body: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
  cameraStep: {
    gap: SPACING.sm,
  },
});
