// History tab (DESIGN.md "History", plan task 4b.3): today's stats and scans on this device, newest
// first. Opening a row's emergency contact always asks for re-authentication first (plan "Lock
// (Q9)"); a failed or cancelled prompt keeps the user here (fail closed) and shows a
// dismissible alert banner over the top of the list (it does not shift the rows).
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import type { HistoryEntry } from '../../domain/types';
import { requestReauthentication } from '../../session/reauth';
import { selectClubName, useSessionStore } from '../../session/sessionStore';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BORDER_WIDTH,
  PRESSED_OPACITY,
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { HistoryScanRow } from './HistoryScanRow';
import { HistoryStatsCard } from './HistoryStatsCard';
import { useTodayHistory, type TodayHistoryState } from './useTodayHistory';

export const VIEW_EMERGENCY_CONTACT_PROMPT_REASON = 'View emergency contact';
export const NO_SCANS_TODAY_TEXT = 'No scans yet today';
export const HISTORY_LOAD_FAILED_TEXT = 'History could not be loaded.';
export const REAUTHENTICATION_FAILED_TEXT =
  'Couldn’t confirm it’s you. Tap the scan again to view the emergency contact.';
export const REAUTHENTICATION_FAILED_BANNER_TEST_ID = 'history-reauth-failed';

// Floats over the top of the list area so the rows do not move under the user's finger. VoiceOver
// does not read a new alert on its own, so the banner announces itself each time it appears.
function ReauthenticationFailedBanner({ onDismiss }: { onDismiss: () => void }) {
  const { colors } = useTheme();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(REAUTHENTICATION_FAILED_TEXT);
  }, []);
  return (
    <View
      testID={REAUTHENTICATION_FAILED_BANNER_TEST_ID}
      style={[styles.banner, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Icon name="alert-circle-outline" size={22} color={colors.textPrimary} />
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[styles.bannerText, { color: colors.textPrimary }]}
      >
        {REAUTHENTICATION_FAILED_TEXT}
      </Text>
      <Pressable
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
        style={({ pressed }) => [styles.bannerDismiss, pressed && styles.pressed]}
      >
        <Icon name="close" size={22} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

function HistoryListEmptyContent({
  historyState,
  onRetry,
}: {
  historyState: TodayHistoryState;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  if (historyState.kind === 'loading') {
    return (
      <ActivityIndicator
        accessibilityLabel="Loading history"
        color={colors.accent}
        style={styles.emptyContent}
      />
    );
  }
  if (historyState.kind === 'failed') {
    return (
      <View style={styles.emptyContent}>
        <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.textPrimary }]}>
          {HISTORY_LOAD_FAILED_TEXT}
        </Text>
        <Button label="Retry" variant="secondary" leadingIconName="refresh" onPress={onRetry} />
      </View>
    );
  }
  return (
    <Text style={[styles.messageText, styles.emptyContent, { color: colors.textSecondary }]}>
      {NO_SCANS_TODAY_TEXT}
    </Text>
  );
}

export function HistoryScreen() {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  const { historyState, retryLoad } = useTodayHistory();
  const [isOpeningEmergencyContact, setIsOpeningEmergencyContact] = useState(false);
  // Undefined hides the banner. Each failure gets a new number, so the banner remounts (and
  // announces again) even when a quick retry fails within the same render batch.
  const [failedReauthenticationNumber, setFailedReauthenticationNumber] = useState<
    number | undefined
  >(undefined);
  const failedReauthenticationCountRef = useRef(0);
  // The ref blocks a second tap synchronously; the state only drives the rows' disabled look.
  const isOpeningEmergencyContactRef = useRef(false);

  const openEmergencyContact = useCallback(async (historyId: string) => {
    if (isOpeningEmergencyContactRef.current) return;
    isOpeningEmergencyContactRef.current = true;
    setIsOpeningEmergencyContact(true);
    setFailedReauthenticationNumber(undefined);
    try {
      const isAuthenticated = await requestReauthentication(VIEW_EMERGENCY_CONTACT_PROMPT_REASON);
      if (isAuthenticated) {
        router.push(`/emergency/${historyId}`);
      } else {
        failedReauthenticationCountRef.current += 1;
        setFailedReauthenticationNumber(failedReauthenticationCountRef.current);
      }
    } finally {
      isOpeningEmergencyContactRef.current = false;
      setIsOpeningEmergencyContact(false);
    }
  }, []);

  const entries = historyState.kind === 'loaded' ? historyState.entries : [];

  const renderHistoryRow = ({ item, index }: { item: HistoryEntry; index: number }) => (
    <HistoryScanRow
      entry={item}
      isFirstRow={index === 0}
      isLastRow={index === entries.length - 1}
      onOpenEmergencyContact={(historyId) => void openEmergencyContact(historyId)}
      isOpeningEmergencyContact={isOpeningEmergencyContact}
    />
  );

  const listHeader = (
    <View style={styles.listHeader}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
          History
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Today, this device</Text>
      </View>
      {historyState.kind === 'loaded' && <HistoryStatsCard stats={historyState.stats} />}
      {historyState.kind !== 'failed' && (
        <Text accessibilityRole="header" style={[styles.section, { color: colors.textPrimary }]}>
          Recent scans
        </Text>
      )}
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScreenHeader clubName={clubName} />
      <View style={styles.container}>
        <FlatList
          testID="history-list"
          data={entries}
          keyExtractor={(entry) => entry.id}
          renderItem={renderHistoryRow}
          extraData={isOpeningEmergencyContact}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <HistoryListEmptyContent historyState={historyState} onRetry={retryLoad} />
          }
          contentContainerStyle={styles.listContent}
        />
        {failedReauthenticationNumber !== undefined && (
          <ReauthenticationFailedBanner
            key={failedReauthenticationNumber}
            onDismiss={() => setFailedReauthenticationNumber(undefined)}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: SPACING.lg,
  },
  listHeader: {
    gap: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  title: { ...TYPOGRAPHY.title },
  subtitle: { ...TYPOGRAPHY.support },
  section: { ...TYPOGRAPHY.section },
  messageText: { ...TYPOGRAPHY.body },
  banner: {
    position: 'absolute',
    top: SPACING.sm,
    left: SPACING.screenHorizontal,
    right: SPACING.screenHorizontal,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingVertical: SPACING.xs,
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.card,
  },
  bannerText: {
    ...TYPOGRAPHY.body,
    flex: 1,
  },
  bannerDismiss: {
    minWidth: TOUCH_TARGET.minimum,
    minHeight: TOUCH_TARGET.minimum,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
  emptyContent: {
    gap: SPACING.md,
    paddingVertical: SPACING.lg,
  },
});
