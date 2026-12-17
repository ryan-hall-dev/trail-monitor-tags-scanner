// The result panel shown over the Scan tab (DESIGN.md "Result panel", plan task 4b.2b).
// Interface contract with 4b.2a (scanner): keep the exported props type and component name.
//
// - Valid / Expired / Revoked show the rider, the verification source and, when a contact exists,
//   the Emergency details button (Q6). Unable to verify / Invalid QR show only the reason (Q7).
// - Valid resets itself after 3 s. The countdown pauses while the user touches the panel and while
//   this screen is not focused (the ICE route is pushed on top while the panel stays mounted); it
//   restarts from 3 when it may run again. Other statuses wait for "Scan next".
// - With a screen reader (VoiceOver/TalkBack) on, Valid never auto-resets: it shows "Tap Scan next to
//   continue." and waits, so the result is not taken away while it is being read.
// - Offline results show the Offline marker, Unable to verify included (only the roster sync time,
//   never personal data).
// - Feedback (sound/haptic) and the VoiceOver announcement run once per scan (per historyId). The
//   panel is not a live region, so the countdown text is never re-read every second.
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { StatusBadge } from '../../components/StatusBadge';
import { scanStatusAllowsPersonalData } from '../../domain/scanStatusRules';
import type { ScanResult } from '../../domain/types';
import { playScanFeedback } from '../../feedback/scanFeedback';
import { logger } from '../../logging/logger';
import { recordAppActivity } from '../../session/appLock';
import { getCurrentSettings } from '../../settings/settingsStore';
import { useTheme } from '../../theme/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import {
  VALID_AUTO_RESET_SECONDS,
  buildResultAnnouncement,
  describeAutoResetCountdown,
  describeOfflineRosterSync,
  describeOfflineVerification,
  describePreviouslyScanned,
  describeRiderDetailLine,
  getNoPersonalDataExplanation,
  SCREEN_READER_SCAN_NEXT_PROMPT,
} from './scanResultCopy';

export interface ScanResultPanelProps {
  scanResult: ScanResult;
  /** History row id of this scan; the emergency route is `/emergency/<historyId>`. */
  historyId: string;
  /** Called when the panel wants to return to the scanner (Valid auto-reset at 0 s, or "Scan next"). */
  onScanNext: () => void;
  /** Called by the "Sync now" action on Unable to verify (roster/connection reasons). */
  onSyncNow?: () => void;
  /**
   * The session's last roster sync, for the Offline marker of an Unable to verify result (those
   * carry no rosterSyncedAt of their own).
   */
  rosterLastSyncedAt?: string;
}

const COUNTDOWN_TICK_MILLISECONDS = 1000;
// Long enough for the push to blur this screen; if it has not, the press is treated as lost.
const EMERGENCY_CONTACT_OPENING_SAFETY_TIMEOUT_MILLISECONDS = 2000;

function useIsScreenReaderEnabled(): boolean {
  const [isScreenReaderEnabled, setIsScreenReaderEnabled] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((isEnabled) => {
        if (isCurrent) setIsScreenReaderEnabled(isEnabled);
      })
      .catch((screenReaderQueryError: unknown) => {
        // Unknown: keep the sighted default (countdown runs); the change event still applies later.
        logger.warn('scan_result.screen_reader_query_failed', { error: screenReaderQueryError });
      });
    const screenReaderSubscription = AccessibilityInfo.addEventListener(
      'screenReaderChanged',
      setIsScreenReaderEnabled,
    );
    return () => {
      isCurrent = false;
      screenReaderSubscription.remove();
    };
  }, []);
  return isScreenReaderEnabled;
}

export function ScanResultPanel({
  scanResult,
  historyId,
  onScanNext,
  onSyncNow,
  rosterLastSyncedAt,
}: ScanResultPanelProps) {
  const { colors, statusColors } = useTheme();
  const router = useRouter();
  const isFocused = useIsFocused();
  const isScreenReaderEnabled = useIsScreenReaderEnabled();
  const [isUserTouchingPanel, setIsUserTouchingPanel] = useState(false);
  const [autoResetSecondsRemaining, setAutoResetSecondsRemaining] =
    useState(VALID_AUTO_RESET_SECONDS);
  // Set on the Emergency details press, before the navigation blur arrives, so no tick can reset
  // the scanner in between and a second tap cannot push the route twice. Cleared when the panel
  // regains focus, or after a safety timeout if the push never blurred it (so the countdown and
  // the button cannot stay frozen).
  const isOpeningEmergencyContactRef = useRef(false);
  const emergencyContactSafetyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastResultHistoryIdRef = useRef<string | null>(null);

  const isValidResult = scanResult.status === 'valid';
  const isAutoResetRunning =
    isValidResult && isFocused && !isUserTouchingPanel && !isScreenReaderEnabled;

  const handleNewResult = useEffectEvent(() => {
    recordAppActivity();
    void playScanFeedback(scanResult.status, getCurrentSettings());
    AccessibilityInfo.announceForAccessibility(buildResultAnnouncement(scanResult));
  });

  useEffect(() => {
    // The ref also guards against StrictMode's double effect run in development.
    if (lastResultHistoryIdRef.current === historyId) return;
    lastResultHistoryIdRef.current = historyId;
    handleNewResult();
  }, [historyId]);

  useEffect(() => {
    if (isFocused) clearOpeningEmergencyContact();
  }, [isFocused]);

  useEffect(() => clearOpeningEmergencyContact, []);

  function clearOpeningEmergencyContact() {
    isOpeningEmergencyContactRef.current = false;
    if (emergencyContactSafetyTimeoutRef.current !== null) {
      clearTimeout(emergencyContactSafetyTimeoutRef.current);
      emergencyContactSafetyTimeoutRef.current = null;
    }
  }

  const resetToScanner = useEffectEvent(() => onScanNext());

  useEffect(() => {
    if (!isAutoResetRunning) return;
    let secondsRemaining = VALID_AUTO_RESET_SECONDS;
    const countdownInterval = setInterval(() => {
      if (isOpeningEmergencyContactRef.current) return;
      secondsRemaining -= 1;
      setAutoResetSecondsRemaining(secondsRemaining);
      if (secondsRemaining === 0) {
        clearInterval(countdownInterval);
        resetToScanner();
      }
    }, COUNTDOWN_TICK_MILLISECONDS);
    return () => {
      clearInterval(countdownInterval);
      // A paused countdown restarts from the beginning when it may run again.
      setAutoResetSecondsRemaining(VALID_AUTO_RESET_SECONDS);
    };
  }, [isAutoResetRunning, historyId]);

  function handleScanNextPress() {
    recordAppActivity();
    onScanNext();
  }

  function handleSyncNowPress() {
    recordAppActivity();
    onSyncNow?.();
  }

  function handleEmergencyContactPress() {
    if (isOpeningEmergencyContactRef.current) return;
    recordAppActivity();
    isOpeningEmergencyContactRef.current = true;
    emergencyContactSafetyTimeoutRef.current = setTimeout(
      clearOpeningEmergencyContact,
      EMERGENCY_CONTACT_OPENING_SAFETY_TIMEOUT_MILLISECONDS,
    );
    router.push({ pathname: '/emergency/[historyId]', params: { historyId } });
  }

  return (
    <View
      testID="scan-result-panel"
      style={[styles.container, { backgroundColor: colors.background }]}
      onTouchStart={() => {
        recordAppActivity();
        setIsUserTouchingPanel(true);
      }}
      onTouchEnd={() => setIsUserTouchingPanel(false)}
      onTouchCancel={() => setIsUserTouchingPanel(false)}
    >
      <ScrollView contentContainerStyle={styles.content}>
        <StatusBadge status={scanResult.status} size="large" testID="scan-result-status" />

        {scanStatusAllowsPersonalData(scanResult.status) ? (
          <RiderDetails scanResult={scanResult} />
        ) : (
          <NoPersonalDataReason
            scanResult={scanResult}
            rosterSyncedAt={scanResult.rosterSyncedAt ?? rosterLastSyncedAt}
          />
        )}

        <View style={styles.actions}>
          {scanStatusAllowsPersonalData(scanResult.status) &&
            scanResult.emergencyContact !== undefined && (
              <Button
                testID="scan-result-emergency-contact"
                label="Emergency details"
                variant="secondary"
                leadingIconName="heart-outline"
                accessibilityHint="Opens the rider's emergency contact"
                onPress={handleEmergencyContactPress}
              />
            )}
          {!scanStatusAllowsPersonalData(scanResult.status) &&
            getNoPersonalDataExplanation(scanResult).nextAction === 'sync_now' &&
            onSyncNow !== undefined && (
              <Button
                testID="scan-result-sync-now"
                label="Sync now"
                variant="secondary"
                leadingIconName="sync-outline"
                onPress={handleSyncNowPress}
              />
            )}
          <Button
            testID="scan-result-scan-next"
            label="Scan next"
            leadingIconName="scan-outline"
            onPress={handleScanNextPress}
          />
        </View>

        {isValidResult && isScreenReaderEnabled && (
          <Text
            testID="scan-result-scan-next-prompt"
            style={[styles.supportText, { color: colors.textSecondary }]}
          >
            {SCREEN_READER_SCAN_NEXT_PROMPT}
          </Text>
        )}
        {isValidResult && !isScreenReaderEnabled && (
          <View testID="scan-result-auto-reset" style={styles.countdown}>
            <View
              style={[styles.countdownTrack, { backgroundColor: colors.border }]}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View
                testID="scan-result-auto-reset-bar"
                style={[
                  styles.countdownBar,
                  {
                    backgroundColor: statusColors[scanResult.status].fg,
                    width: `${(autoResetSecondsRemaining / VALID_AUTO_RESET_SECONDS) * 100}%`,
                  },
                ]}
              />
            </View>
            <Text style={[styles.supportText, { color: colors.textSecondary }]}>
              {isAutoResetRunning
                ? describeAutoResetCountdown(autoResetSecondsRemaining)
                : 'Paused'}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function RiderDetails({ scanResult }: { scanResult: ScanResult }) {
  const { colors } = useTheme();
  const riderDetailLine = describeRiderDetailLine(scanResult);

  return (
    <View style={styles.section}>
      {scanResult.riderName !== undefined && (
        <Text style={[styles.riderName, { color: colors.textPrimary }]}>
          {scanResult.riderName}
        </Text>
      )}
      {scanResult.clubName !== undefined && (
        <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{scanResult.clubName}</Text>
      )}
      {riderDetailLine !== undefined && (
        <Text style={[styles.bodyText, { color: colors.textPrimary }]}>{riderDetailLine}</Text>
      )}
      {scanResult.source === 'offline' && (
        <OfflineBadge detailText={describeOfflineVerification(scanResult.rosterSyncedAt)} />
      )}
      {scanResult.previouslyScannedAt !== undefined && (
        <View style={styles.noticeRow}>
          <Icon name="information-circle-outline" size={18} color={colors.textSecondary} />
          <Text style={[styles.supportText, { color: colors.textSecondary }]}>
            {describePreviouslyScanned(scanResult.previouslyScannedAt)}
          </Text>
        </View>
      )}
    </View>
  );
}

// Reads only the status, reason, source and roster sync time: never the rider, club or contact
// fields (Q7).
function NoPersonalDataReason({
  scanResult,
  rosterSyncedAt,
}: {
  scanResult: ScanResult;
  rosterSyncedAt: string | undefined;
}) {
  const { colors } = useTheme();
  const explanation = getNoPersonalDataExplanation(scanResult);

  return (
    <View style={styles.section}>
      <Text style={[styles.reasonTitle, { color: colors.textPrimary }]}>{explanation.title}</Text>
      <Text style={[styles.bodyText, { color: colors.textSecondary }]}>{explanation.detail}</Text>
      {scanResult.source === 'offline' && (
        <OfflineBadge detailText={describeOfflineRosterSync(rosterSyncedAt)} />
      )}
    </View>
  );
}

// DESIGN.md "Offline results": cloud-offline icon, "Offline" and the roster sync detail.
function OfflineBadge({ detailText }: { detailText: string | undefined }) {
  const { colors } = useTheme();
  return (
    <View
      testID="scan-result-offline-badge"
      accessible
      accessibilityRole="text"
      accessibilityLabel={detailText === undefined ? 'Offline' : `Offline. ${detailText}`}
      style={[styles.offlineBadge, { borderColor: colors.border }]}
    >
      <Icon
        testID="scan-result-offline-badge-icon-cloud-offline-outline"
        name="cloud-offline-outline"
        size={18}
        color={colors.textPrimary}
      />
      <Text style={[styles.offlineLabel, { color: colors.textPrimary }]}>Offline</Text>
      {detailText !== undefined && (
        <Text style={[styles.supportText, { color: colors.textSecondary }]}>{detailText}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingVertical: SPACING.lg,
    gap: SPACING.lg,
  },
  section: {
    alignItems: 'center',
    gap: SPACING.xs,
  },
  riderName: {
    ...TYPOGRAPHY.section,
    textAlign: 'center',
  },
  reasonTitle: {
    ...TYPOGRAPHY.section,
    textAlign: 'center',
  },
  bodyText: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
  supportText: {
    ...TYPOGRAPHY.support,
    textAlign: 'center',
    flexShrink: 1,
  },
  offlineBadge: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.pill,
  },
  offlineLabel: {
    ...TYPOGRAPHY.bodyStrong,
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  actions: {
    gap: SPACING.md,
  },
  countdown: {
    gap: SPACING.sm,
  },
  countdownTrack: {
    height: 4,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  countdownBar: {
    height: '100%',
  },
});
