// Settings tab (plan task 4b.4, DESIGN.md "Settings"): Registration, Sync, Preferences, About and
// Deactivate this device. No pending-upload UI (the backend stores no scans).
import Constants from 'expo-constants';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { useRosterSync } from '../../app-shell/AppShellProvider';
import { Button } from '../../components/Button';
import { Card, CardDivider } from '../../components/Card';
import { describeLastSync } from '../../components/ConnectivityPill';
import { InfoRow } from '../../components/InfoRow';
import { ScreenHeader } from '../../components/ScreenHeader';
import { logger } from '../../logging/logger';
import {
  selectClubName,
  selectIsOnline,
  selectRosterSyncStatus,
  selectScannerUuid,
  useSessionStore,
} from '../../session/sessionStore';
import { useAppSettings } from '../../settings/settingsStore';
import type { AppSettings, ThemePreference } from '../../storage/settingsStorage';
import { useTheme } from '../../theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { InlineMessage } from './InlineMessage';
import {
  THEME_PREFERENCE_LABELS,
  describeAppVersion,
  describeRosterValidUntil,
  describeSyncError,
  shortenScannerUuid,
} from './settingsPresentation';
import { useDeviceDeactivation } from './useDeviceDeactivation';

export const PREFERENCE_SAVE_FAILED_MESSAGE = 'Couldn’t save that setting. Try again.';
export const PREFERENCE_SAVE_FAILED_MESSAGE_DURATION_MILLISECONDS = 4000;
export const PRIVACY_NOTE = 'Scan history stays on this device and clears at midnight.';
export const SETTINGS_SCROLL_VIEW_TEST_ID = 'settings-scroll-view';
export const DEACTIVATION_ERROR_MESSAGE_TEST_ID = 'deactivation-error';

const THEME_PREFERENCE_OPTIONS: readonly ThemePreference[] = ['system', 'light', 'dark'];

/** Overline heading plus a Card with hairline dividers between the rows. */
function SettingsSection({ title, children }: { title: string; children: ReactNode[] }) {
  const { colors } = useTheme();
  const rows = children.filter(Boolean);
  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.sectionTitle, { color: colors.textSecondary }]}
      >
        {title}
      </Text>
      <Card style={styles.card}>
        {rows.map((row, rowIndex) => (
          <Fragment key={rowIndex}>
            {rowIndex > 0 && <CardDivider />}
            {row}
          </Fragment>
        ))}
      </Card>
    </View>
  );
}

function RegistrationSection() {
  const clubName = useSessionStore(selectClubName);
  const scannerUuid = useSessionStore(selectScannerUuid);
  return (
    <SettingsSection title="Registration">
      <InfoRow
        leadingIconName="people-outline"
        label="Registered club"
        value={clubName ?? 'Not synced yet'}
      />
      <InfoRow
        leadingIconName="key-outline"
        label="Scanner ID"
        value={shortenScannerUuid(scannerUuid)}
      />
      <InfoRow leadingIconName="shield-checkmark" label="Device status" value="Active" />
    </SettingsSection>
  );
}

function SyncSection() {
  const rosterSync = useRosterSync();
  const rosterSyncStatus = useSessionStore(selectRosterSyncStatus);
  const isOnline = useSessionStore(selectIsOnline);
  // Covers the moment before the controller writes 'syncing' (it reads credentials first).
  const [isManualSyncInFlight, setIsManualSyncInFlight] = useState(false);
  const isSyncing = isManualSyncInFlight || rosterSyncStatus.state === 'syncing';

  const syncNow = async () => {
    setIsManualSyncInFlight(true);
    try {
      await rosterSync.syncNow('manual'); // Never rejects; failures land in rosterSyncStatus.
    } finally {
      setIsManualSyncInFlight(false);
    }
  };

  return (
    <SettingsSection title="Sync">
      <InfoRow
        leadingIconName="cloud-download-outline"
        label="Roster"
        value={describeLastSync(rosterSyncStatus.lastSyncedAt)}
      />
      <InfoRow
        leadingIconName="time-outline"
        label="Valid until"
        value={describeRosterValidUntil(rosterSyncStatus.rosterValidUntil)}
      />
      <InfoRow
        leadingIconName={isOnline ? 'pulse-outline' : 'warning-outline'}
        label="Connection"
        value={isOnline ? 'Online' : 'Offline'}
      />
      <View style={styles.syncAction}>
        <Button
          label="Sync now"
          variant="secondary"
          leadingIconName="sync-outline"
          isLoading={isSyncing}
          onPress={() => void syncNow()}
        />
        {!isSyncing && rosterSyncStatus.state === 'error' && (
          <InlineMessage message={describeSyncError(rosterSyncStatus.lastErrorKind)} />
        )}
      </View>
    </SettingsSection>
  );
}

function PreferencesSection() {
  const soundEnabled = useAppSettings((settings) => settings.soundEnabled);
  const hapticsEnabled = useAppSettings((settings) => settings.hapticsEnabled);
  const keepAwakeEnabled = useAppSettings((settings) => settings.keepAwakeEnabled);
  const themePreference = useAppSettings((settings) => settings.themePreference);
  const updateSetting = useAppSettings((settings) => settings.updateSetting);
  const [saveErrorMessage, setSaveErrorMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (saveErrorMessage === undefined) return undefined;
    const clearTimer = setTimeout(
      () => setSaveErrorMessage(undefined),
      PREFERENCE_SAVE_FAILED_MESSAGE_DURATION_MILLISECONDS,
    );
    return () => clearTimeout(clearTimer);
  }, [saveErrorMessage]);

  // updateSetting writes to storage first and throws on failure, so the store (and this screen)
  // keep the saved value.
  const savePreference = <Name extends keyof AppSettings>(
    settingName: Name,
    value: AppSettings[Name],
  ) => {
    try {
      updateSetting(settingName, value);
      setSaveErrorMessage(undefined);
    } catch (saveError) {
      logger.error('settings.preference_save_failed', { settingName, error: saveError });
      setSaveErrorMessage(PREFERENCE_SAVE_FAILED_MESSAGE);
    }
  };

  const chooseAppearance = () => {
    Alert.alert('Appearance', undefined, [
      ...THEME_PREFERENCE_OPTIONS.map((option) => ({
        text: THEME_PREFERENCE_LABELS[option],
        onPress: () => savePreference('themePreference', option),
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  return (
    <SettingsSection title="Preferences">
      <InfoRow
        leadingIconName="volume-high-outline"
        label="Scan sounds"
        switchValue={soundEnabled}
        onSwitchValueChange={(nextValue) => savePreference('soundEnabled', nextValue)}
      />
      <InfoRow
        leadingIconName="phone-portrait-outline"
        label="Vibration"
        switchValue={hapticsEnabled}
        onSwitchValueChange={(nextValue) => savePreference('hapticsEnabled', nextValue)}
      />
      <InfoRow
        leadingIconName="sunny-outline"
        label="Keep screen awake"
        switchValue={keepAwakeEnabled}
        onSwitchValueChange={(nextValue) => savePreference('keepAwakeEnabled', nextValue)}
      />
      <InfoRow
        leadingIconName="contrast-outline"
        label="Appearance"
        value={THEME_PREFERENCE_LABELS[themePreference]}
        accessibilityHint="Choose System, Light or Dark"
        onPress={chooseAppearance}
      />
      {saveErrorMessage !== undefined && (
        <View style={styles.rowMessage}>
          <InlineMessage message={saveErrorMessage} />
        </View>
      )}
    </SettingsSection>
  );
}

function AboutSection() {
  const { colors } = useTheme();
  const appVersionText = describeAppVersion(
    Constants.expoConfig?.version,
    Constants.platform?.ios?.buildNumber ?? Constants.expoConfig?.ios?.buildNumber,
  );
  return (
    <SettingsSection title="About">
      <InfoRow
        leadingIconName="information-circle-outline"
        label="Version"
        value={appVersionText}
      />
      <Text style={[styles.privacyNote, { color: colors.textSecondary }]}>{PRIVACY_NOTE}</Text>
    </SettingsSection>
  );
}

export function SettingsScreen() {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  const { requestDeviceDeactivation, isDeactivating, deactivationErrorMessage } =
    useDeviceDeactivation();
  const settingsScrollViewRef = useRef<ScrollViewInstance>(null);

  // The deactivation message sits at the very bottom of the scroll content, so bring it into view
  // when it appears (otherwise it can sit just below the visible area, above the tab bar).
  useEffect(() => {
    if (deactivationErrorMessage !== undefined) {
      settingsScrollViewRef.current?.scrollToEnd({ animated: true });
    }
  }, [deactivationErrorMessage]);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader clubName={clubName} />
      <ScrollView
        ref={settingsScrollViewRef}
        testID={SETTINGS_SCROLL_VIEW_TEST_ID}
        contentContainerStyle={styles.content}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
          Settings
        </Text>
        <RegistrationSection />
        <SyncSection />
        <PreferencesSection />
        <AboutSection />
        <View style={styles.deactivate}>
          {deactivationErrorMessage !== undefined && (
            <InlineMessage
              testID={DEACTIVATION_ERROR_MESSAGE_TEST_ID}
              message={deactivationErrorMessage}
            />
          )}
          <Button
            label="Deactivate this device"
            variant="destructive"
            leadingIconName="power-outline"
            isLoading={isDeactivating}
            accessibilityHint="Removes the roster and today’s history from this phone"
            onPress={requestDeviceDeactivation}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: SPACING.screenHorizontal,
    gap: SPACING.lg,
    // The tab bar sits below the scene (not over it), so this only needs to keep the last row off
    // its edge.
    paddingBottom: SPACING.xl,
  },
  title: {
    ...TYPOGRAPHY.title,
  },
  section: {
    gap: SPACING.sm,
  },
  sectionTitle: {
    ...TYPOGRAPHY.overline,
  },
  card: {
    paddingVertical: SPACING.xs,
  },
  syncAction: {
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  rowMessage: {
    paddingVertical: SPACING.sm,
  },
  privacyNote: {
    ...TYPOGRAPHY.support,
    paddingVertical: SPACING.sm,
  },
  deactivate: {
    gap: SPACING.sm,
  },
});
