// The Home tab (DESIGN.md Home): the app's landing screen. Brand header (club name + the
// ConnectivityPill with the manual sync), one large Scan button that opens the camera route, and
// today's scan count. The count reloads every time Home regains focus (it stays mounted under /scan).
import { router, useFocusEffect } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useRosterSync } from '../../app-shell/AppShellProvider';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { ConnectivityPill } from '../../components/ConnectivityPill';
import { ScreenHeader } from '../../components/ScreenHeader';
import {
  selectClubName,
  selectIsOnline,
  selectRosterSyncStatus,
  useSessionStore,
} from '../../session/sessionStore';
import { useTheme } from '../../theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { useTodayScanCount } from '../scanner/useTodayScanCount';

export const HOME_SCREEN_TITLE = 'Home';
export const HOME_SCAN_BUTTON_TEST_ID = 'home-scan-button';
export const HOME_REPORT_TAG_BUTTON_TEST_ID = 'home-report-tag-button';
export const TODAY_SCAN_COUNT_TEST_ID = 'today-scan-count';

function describeTodayScanCount(todayScanCount: number | undefined): string {
  if (todayScanCount === undefined) return 'Scans today';
  return todayScanCount === 1 ? 'scan today' : 'scans today';
}

export function HomeScreen() {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  const isOnline = useSessionStore(selectIsOnline);
  const rosterSyncStatus = useSessionStore(selectRosterSyncStatus);
  const rosterSync = useRosterSync();
  const { todayScanCount, refreshTodayScanCount } = useTodayScanCount();

  // Runs on every focus gain (the mount load in useTodayScanCount covers the first one).
  useFocusEffect(refreshTodayScanCount);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader
        clubName={clubName}
        accessory={
          <ConnectivityPill
            isOnline={isOnline}
            lastSyncedAt={rosterSyncStatus.lastSyncedAt}
            rosterValidUntil={rosterSyncStatus.rosterValidUntil}
            hasLastSyncFailed={rosterSyncStatus.lastErrorKind !== undefined}
            onSyncPress={() => {
              void rosterSync.syncNow('manual');
            }}
            isSyncing={rosterSyncStatus.state === 'syncing'}
          />
        }
      />
      <View style={styles.content}>
        {/* Screen title for VoiceOver only: the approved layout has no visible title. */}
        <Text accessibilityRole="header" style={styles.screenReaderOnlyTitle}>
          {HOME_SCREEN_TITLE}
        </Text>
        {/* navigate (not push): a second tap while /scan is opening cannot stack another camera. */}
        <Button
          testID={HOME_SCAN_BUTTON_TEST_ID}
          label="Scan"
          leadingIconName="scan-outline"
          onPress={() => router.navigate('/scan')}
        />
        <Button
          testID={HOME_REPORT_TAG_BUTTON_TEST_ID}
          label="Report a tag"
          variant="secondary"
          leadingIconName="warning-outline"
          onPress={() => router.navigate('/report-tag')}
        />
        <Card>
          <View
            testID={TODAY_SCAN_COUNT_TEST_ID}
            accessible
            accessibilityRole="text"
            accessibilityLabel={
              todayScanCount === undefined
                ? 'Scans today'
                : `${todayScanCount} ${describeTodayScanCount(todayScanCount)}`
            }
            style={styles.todayCountRow}
          >
            {todayScanCount !== undefined && (
              <Text style={[styles.todayCountValue, { color: colors.textPrimary }]}>
                {todayScanCount}
              </Text>
            )}
            <Text style={[styles.todayCountLabel, { color: colors.textPrimary }]}>
              {describeTodayScanCount(todayScanCount)}
            </Text>
          </View>
        </Card>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    flex: 1,
    padding: SPACING.screenHorizontal,
    gap: SPACING.md,
  },
  screenReaderOnlyTitle: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    color: 'transparent',
  },
  todayCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.sm,
  },
  todayCountValue: {
    ...TYPOGRAPHY.stat,
  },
  todayCountLabel: {
    ...TYPOGRAPHY.body,
  },
});
