import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { isSameLocalDay } from '../domain/localDate';
import { useTheme } from '../theme/ThemeProvider';
import {
  BORDER_WIDTH,
  BRAND_PALETTE,
  HEADER_MAX_FONT_SIZE_MULTIPLIER,
  PRESSED_OPACITY,
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../theme/tokens';
import { Icon } from './Icon';

/** Local "HH:mm" for an ISO timestamp. Throws on an unparseable value (it comes from our own store). */
export function formatLocalHoursMinutes(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    throw new Error('formatLocalHoursMinutes: invalid ISO timestamp');
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

const DAY_AND_MONTH_FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

/** "07:12" when the sync was today (local), otherwise "15 Dec 07:12". */
function formatLastSyncMoment(lastSyncedAt: string, now: Date): string {
  const hoursMinutes = formatLocalHoursMinutes(lastSyncedAt);
  const lastSyncedDate = new Date(lastSyncedAt);
  if (isSameLocalDay(lastSyncedDate, now)) return hoursMinutes;
  return `${DAY_AND_MONTH_FORMAT.format(lastSyncedDate)} ${hoursMinutes}`;
}

/** "Not synced yet", "Synced 07:12" (today) or "Synced 15 Dec 07:12" (another day). */
export function describeLastSync(lastSyncedAt: string | undefined, now: Date = new Date()): string {
  return lastSyncedAt === undefined
    ? 'Not synced yet'
    : `Synced ${formatLastSyncMoment(lastSyncedAt, now)}`;
}

export interface HeaderSyncStatus {
  visibleText: string;
  accessibilityText: string;
  /** No usable offline roster, or the last sync failed: shown with a warning icon. */
  isWarning: boolean;
}

export interface HeaderSyncStatusInput {
  lastSyncedAt: string | undefined;
  rosterValidUntil: string | undefined;
  hasLastSyncFailed: boolean;
  now: Date;
}

/**
 * What the header says about the offline roster. A missing or expired roster wins over everything
 * (offline scans cannot verify), then a failed last sync (kept until the next success), then the
 * last sync time. An unparsable rosterValidUntil counts as expired, like rosterSync's purge.
 */
export function describeHeaderSyncStatus({
  lastSyncedAt,
  rosterValidUntil,
  hasLastSyncFailed,
  now,
}: HeaderSyncStatusInput): HeaderSyncStatus {
  const hasUsableRoster =
    rosterValidUntil !== undefined && Date.parse(rosterValidUntil) > now.getTime();
  if (!hasUsableRoster) {
    return {
      visibleText: 'No offline roster',
      accessibilityText: hasLastSyncFailed
        ? 'No offline roster. Last sync failed'
        : 'No offline roster',
      isWarning: true,
    };
  }
  if (hasLastSyncFailed) {
    if (lastSyncedAt === undefined) {
      return { visibleText: 'Sync failed', accessibilityText: 'Sync failed', isWarning: true };
    }
    return {
      visibleText: `Sync failed · ${formatLastSyncMoment(lastSyncedAt, now)}`,
      accessibilityText: `Sync failed. ${describeLastSync(lastSyncedAt, now)}`,
      isWarning: true,
    };
  }
  const lastSyncText = describeLastSync(lastSyncedAt, now);
  return { visibleText: lastSyncText, accessibilityText: lastSyncText, isWarning: false };
}

export interface ConnectivityPillProps {
  /** 'unknown' until the first network state arrives: no connectivity indicator is shown. */
  isOnline: boolean | 'unknown';
  /** ISO timestamp of the last successful roster sync. */
  lastSyncedAt?: string;
  /** ISO expiry of the stored offline roster; undefined when there is none. Required on purpose. */
  rosterValidUntil: string | undefined;
  /** True from a failed sync until the next successful one. */
  hasLastSyncFailed: boolean;
  /** Manual sync. When omitted the sync status shows without a button. */
  onSyncPress?: () => void;
  isSyncing?: boolean;
  /** Clock for "today" and roster expiry; tests pin it. */
  now?: Date;
  testID?: string;
}

/**
 * Online/offline indicator plus an outlined sync-status button ("Synced HH:mm", "No offline roster",
 * "Sync failed · HH:mm"). Designed for the Forest header band (same in both themes), so it uses
 * onHeader colours. Offline and warning states show an icon, not only a colour change.
 */
export function ConnectivityPill({
  isOnline,
  lastSyncedAt,
  rosterValidUntil,
  hasLastSyncFailed,
  onSyncPress,
  isSyncing = false,
  now = new Date(),
  testID,
}: ConnectivityPillProps) {
  const { colors } = useTheme();
  const headerSyncStatus = describeHeaderSyncStatus({
    lastSyncedAt,
    rosterValidUntil,
    hasLastSyncFailed,
    now,
  });

  const syncContent = (
    <>
      {headerSyncStatus.isWarning && (
        <Icon
          testID="sync-status-icon-warning"
          name="alert-circle-outline"
          size={16}
          color={colors.onHeader}
        />
      )}
      <Text
        maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
        style={[styles.text, { color: colors.onHeader }]}
      >
        {headerSyncStatus.visibleText}
      </Text>
      {onSyncPress &&
        (isSyncing ? (
          <ActivityIndicator size="small" color={colors.onHeader} />
        ) : (
          <Icon name="sync-outline" size={18} color={colors.onHeader} />
        ))}
    </>
  );

  return (
    <View testID={testID} style={styles.container}>
      {isOnline !== 'unknown' && <ConnectivityIndicator isOnline={isOnline} />}
      {onSyncPress ? (
        <Pressable
          onPress={onSyncPress}
          disabled={isSyncing}
          accessibilityRole="button"
          accessibilityLabel={`Sync now. ${headerSyncStatus.accessibilityText}`}
          accessibilityState={{ disabled: isSyncing, busy: isSyncing }}
          style={({ pressed }) => [
            styles.syncPill,
            { borderColor: colors.onHeader },
            pressed && styles.pressed,
          ]}
        >
          {syncContent}
        </Pressable>
      ) : (
        <View
          accessible
          accessibilityRole="text"
          accessibilityLabel={headerSyncStatus.accessibilityText}
          style={[styles.syncPill, { borderColor: colors.onHeader }]}
        >
          {syncContent}
        </View>
      )}
    </View>
  );
}

function ConnectivityIndicator({ isOnline }: { isOnline: boolean }) {
  const { colors } = useTheme();
  const connectivityLabel = isOnline ? 'Online' : 'Offline';
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={connectivityLabel}
      style={styles.connectivity}
    >
      {isOnline ? (
        // The header band is Forest in both themes, so Mint is the visible "online" dot on it.
        <Icon
          testID="connectivity-icon-online"
          name="ellipse"
          size={12}
          color={BRAND_PALETTE.mint}
        />
      ) : (
        <Icon
          testID="connectivity-icon-offline"
          name="warning-outline"
          size={16}
          color={colors.onHeader}
        />
      )}
      <Text
        maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
        style={[styles.text, { color: colors.onHeader }]}
      >
        {connectivityLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  connectivity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: TOUCH_TARGET.minimum,
    paddingHorizontal: SPACING.md,
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.pill,
  },
  text: {
    ...TYPOGRAPHY.support,
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
});
