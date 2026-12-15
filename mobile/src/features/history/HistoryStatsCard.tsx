// Today's totals (DESIGN.md "History"): total scans, then one row per status with the small
// StatusBadge (icon + label, so colour is never the only signal) and its count.
import { StyleSheet, Text, View } from 'react-native';

import { Card, CardDivider } from '../../components/Card';
import { StatusBadge } from '../../components/StatusBadge';
import type { TodayScanStats } from '../../storage/historyRepository';
import { SCAN_STATUSES, STATUS_LABELS } from '../../theme/statusPresentation';
import { useTheme } from '../../theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';

export function describeScanCount(scanCount: number): string {
  return scanCount === 1 ? 'scan' : 'scans';
}

export function HistoryStatsCard({ stats }: { stats: TodayScanStats }) {
  const { colors } = useTheme();
  return (
    <Card testID="history-stats">
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${stats.totalScanCount} ${describeScanCount(stats.totalScanCount)} today`}
        style={styles.totalRow}
      >
        <Text style={[styles.totalCount, { color: colors.textPrimary }]}>
          {stats.totalScanCount}
        </Text>
        <Text style={[styles.totalLabel, { color: colors.textPrimary }]}>
          {describeScanCount(stats.totalScanCount)}
        </Text>
      </View>
      {SCAN_STATUSES.map((status) => (
        <View key={status}>
          <CardDivider />
          <View
            accessible
            accessibilityRole="text"
            accessibilityLabel={`${STATUS_LABELS[status]}, ${stats.scanCountByStatus[status]}`}
            style={styles.statusRow}
          >
            <View style={styles.statusBadge}>
              <StatusBadge status={status} size="small" />
            </View>
            <Text style={[styles.statusCount, { color: colors.textPrimary }]}>
              {stats.scanCountByStatus[status]}
            </Text>
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: SPACING.sm,
    paddingBottom: SPACING.sm,
  },
  totalCount: {
    ...TYPOGRAPHY.stat,
  },
  totalLabel: {
    ...TYPOGRAPHY.body,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  statusBadge: {
    flex: 1,
  },
  statusCount: {
    ...TYPOGRAPHY.bodyStrong,
  },
});
