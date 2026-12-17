// One row of today's scans (DESIGN.md "History"): local time, status badge, the rider name and club
// (Valid/Expired/Revoked only), and the online/offline source. Unable to verify and Invalid QR rows
// never show personal data (plan Q7); they show the reason instead. Only rows with an emergency
// contact are pressable and show a chevron (plan Q6); the others keep an empty space of the same
// width so the time column lines up.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { formatLocalHoursMinutes } from '../../components/ConnectivityPill';
import { Icon } from '../../components/Icon';
import { StatusBadge } from '../../components/StatusBadge';
import { scanStatusAllowsPersonalData } from '../../domain/scanStatusRules';
import type { HistoryEntry, UnableToVerifyReason, VerificationSource } from '../../domain/types';
import { STATUS_LABELS } from '../../theme/statusPresentation';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BORDER_WIDTH,
  PRESSED_OPACITY,
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../../theme/tokens';

const UNABLE_TO_VERIFY_REASON_TEXT: Record<UnableToVerifyReason, string> = {
  unknown_tag: 'Unknown tag',
  roster_expired: 'Offline roster expired',
  no_roster: 'No offline roster',
  connection_failed: 'Connection failed',
  unrecognised_status: 'Unrecognised tag status',
  club_inactive: 'Club not active',
};

const INVALID_QR_TEXT = 'Not a Trail Monitor Tags tag';
const UNABLE_TO_VERIFY_FALLBACK_TEXT = 'Could not verify';
const RIDER_NAME_FALLBACK_TEXT = 'Unknown rider';

const CHEVRON_ICON_SIZE = 24;

const SOURCE_LABELS: Record<VerificationSource, string> = {
  online: 'Online',
  offline: 'Offline',
};

/** True only for Valid/Expired/Revoked rows that stored an emergency contact. */
export function hasViewableEmergencyContact(entry: HistoryEntry): boolean {
  return scanStatusAllowsPersonalData(entry.status) && entry.emergencyContact !== undefined;
}

/** The main line: the rider name, or (for rows without personal data) the reason. */
function describePrimaryText(entry: HistoryEntry): string {
  if (scanStatusAllowsPersonalData(entry.status))
    return entry.riderName ?? RIDER_NAME_FALLBACK_TEXT;
  if (entry.status === 'invalid_qr') return INVALID_QR_TEXT;
  return entry.reason === undefined
    ? UNABLE_TO_VERIFY_FALLBACK_TEXT
    : UNABLE_TO_VERIFY_REASON_TEXT[entry.reason];
}

/** VoiceOver label, e.g. "14:32, Valid, <rider>, <club>, Online". */
export function describeHistoryRowForAccessibility(entry: HistoryEntry): string {
  const clubName = scanStatusAllowsPersonalData(entry.status) ? entry.clubName : undefined;
  return [
    formatLocalHoursMinutes(entry.scannedAt),
    STATUS_LABELS[entry.status],
    describePrimaryText(entry),
    clubName,
    entry.source === undefined ? undefined : SOURCE_LABELS[entry.source],
  ]
    .filter((part) => part !== undefined)
    .join(', ');
}

export interface HistoryScanRowProps {
  entry: HistoryEntry;
  isFirstRow: boolean;
  isLastRow: boolean;
  /** Called only for rows with a viewable emergency contact. */
  onOpenEmergencyContact: (historyId: string) => void;
  /** True while a re-authentication prompt is showing; rows are not pressable meanwhile. */
  isOpeningEmergencyContact: boolean;
}

export function HistoryScanRow({
  entry,
  isFirstRow,
  isLastRow,
  onOpenEmergencyContact,
  isOpeningEmergencyContact,
}: HistoryScanRowProps) {
  const { colors } = useTheme();
  const clubName = scanStatusAllowsPersonalData(entry.status) ? entry.clubName : undefined;
  const isPressable = hasViewableEmergencyContact(entry);
  const rowFrameStyle = [
    styles.row,
    { backgroundColor: colors.surface, borderColor: colors.border },
    isFirstRow && styles.firstRow,
    isLastRow && styles.lastRow,
    !isFirstRow && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  ];

  const rowContent = (
    <>
      <View style={styles.details}>
        <Text style={[styles.primaryText, { color: colors.textPrimary }]}>
          {describePrimaryText(entry)}
        </Text>
        {clubName !== undefined && (
          <Text style={[styles.supportText, { color: colors.textSecondary }]}>{clubName}</Text>
        )}
        <StatusBadge status={entry.status} size="small" />
      </View>
      <View style={styles.meta}>
        <Text style={[styles.time, { color: colors.textPrimary }]}>
          {formatLocalHoursMinutes(entry.scannedAt)}
        </Text>
        {entry.source !== undefined && (
          <Text style={[styles.supportText, { color: colors.textSecondary }]}>
            {SOURCE_LABELS[entry.source]}
          </Text>
        )}
      </View>
      {isPressable ? (
        <Icon
          testID={`history-row-chevron-${entry.id}`}
          name="chevron-forward"
          size={CHEVRON_ICON_SIZE}
          color={colors.textSecondary}
        />
      ) : (
        // Keeps the time column aligned with rows that show a chevron.
        <View testID={`history-row-chevron-space-${entry.id}`} style={styles.chevronSpace} />
      )}
    </>
  );

  const accessibilityLabel = describeHistoryRowForAccessibility(entry);

  if (!isPressable) {
    return (
      <View
        testID={`history-row-${entry.id}`}
        accessible
        accessibilityRole="text"
        accessibilityLabel={accessibilityLabel}
        style={rowFrameStyle}
      >
        {rowContent}
      </View>
    );
  }

  return (
    <Pressable
      testID={`history-row-${entry.id}`}
      onPress={() => onOpenEmergencyContact(entry.id)}
      disabled={isOpeningEmergencyContact}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="Opens the emergency contact after you authenticate"
      accessibilityState={{ disabled: isOpeningEmergencyContact, busy: isOpeningEmergencyContact }}
      style={({ pressed }) => [rowFrameStyle, pressed && styles.pressed]}
    >
      {rowContent}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: TOUCH_TARGET.minimum,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + SPACING.xs,
    borderLeftWidth: BORDER_WIDTH.card,
    borderRightWidth: BORDER_WIDTH.card,
  },
  firstRow: {
    borderTopWidth: BORDER_WIDTH.card,
    borderTopLeftRadius: RADIUS.card,
    borderTopRightRadius: RADIUS.card,
  },
  lastRow: {
    borderBottomWidth: BORDER_WIDTH.card,
    borderBottomLeftRadius: RADIUS.card,
    borderBottomRightRadius: RADIUS.card,
  },
  details: {
    flex: 1,
    gap: SPACING.xs,
  },
  primaryText: {
    ...TYPOGRAPHY.bodyStrong,
  },
  supportText: {
    ...TYPOGRAPHY.support,
  },
  meta: {
    alignItems: 'flex-end',
    gap: SPACING.xs,
  },
  time: {
    ...TYPOGRAPHY.bodyStrong,
  },
  chevronSpace: {
    width: CHEVRON_ICON_SIZE,
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
});
