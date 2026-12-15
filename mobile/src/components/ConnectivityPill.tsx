import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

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

export function describeLastSync(lastSyncedAt: string | undefined): string {
  return lastSyncedAt === undefined
    ? 'Not synced yet'
    : `Synced ${formatLocalHoursMinutes(lastSyncedAt)}`;
}

export interface ConnectivityPillProps {
  isOnline: boolean;
  /** ISO timestamp of the last successful roster sync. */
  lastSyncedAt?: string;
  /** Manual sync. When omitted the sync time shows without a button. */
  onSyncPress?: () => void;
  isSyncing?: boolean;
  testID?: string;
}

/**
 * Online/offline indicator plus an outlined "Synced HH:mm" sync button. Designed for the Forest header
 * band (same in both themes), so it uses onHeader colours. Offline shows the warning icon, not only a
 * colour change.
 */
export function ConnectivityPill({
  isOnline,
  lastSyncedAt,
  onSyncPress,
  isSyncing = false,
  testID,
}: ConnectivityPillProps) {
  const { colors } = useTheme();
  const connectivityLabel = isOnline ? 'Online' : 'Offline';
  const lastSyncText = describeLastSync(lastSyncedAt);

  const syncContent = (
    <>
      <Text
        maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
        style={[styles.text, { color: colors.onHeader }]}
      >
        {lastSyncText}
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
      {onSyncPress ? (
        <Pressable
          onPress={onSyncPress}
          disabled={isSyncing}
          accessibilityRole="button"
          accessibilityLabel={`Sync now. ${lastSyncText}`}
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
          accessibilityLabel={lastSyncText}
          style={[styles.syncPill, { borderColor: colors.onHeader }]}
        >
          {syncContent}
        </View>
      )}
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
