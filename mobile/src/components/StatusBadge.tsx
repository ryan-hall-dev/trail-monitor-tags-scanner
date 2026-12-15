import { StyleSheet, Text, View } from 'react-native';

import type { ScanStatus } from '../domain/types';
import { getStatusPresentation } from '../theme/statusPresentation';
import { useTheme } from '../theme/ThemeProvider';
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { Icon } from './Icon';

export type StatusBadgeSize = 'large' | 'small';

export interface StatusBadgeProps {
  status: ScanStatus;
  /** `large`: result panel (96pt disc, label in resultTitle). `small`: history/stats rows (24pt). */
  size?: StatusBadgeSize;
  testID?: string;
}

const DISC_DIAMETER: Record<StatusBadgeSize, number> = { large: 96, small: 24 };
const ICON_SIZE: Record<StatusBadgeSize, number> = { large: 56, small: 15 };

/** Icon disc (tint) + icon (fg) + label. The label is always rendered: colour is never the only signal. */
export function StatusBadge({ status, size = 'small', testID }: StatusBadgeProps) {
  const { colorScheme, colors } = useTheme();
  const presentation = getStatusPresentation(status, colorScheme);
  const discDiameter = DISC_DIAMETER[size];
  const isLarge = size === 'large';

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={presentation.label}
      style={isLarge ? styles.largeContainer : styles.smallContainer}
    >
      <View
        testID={testID ? `${testID}-disc` : undefined}
        style={[
          styles.disc,
          { width: discDiameter, height: discDiameter, backgroundColor: presentation.tint },
        ]}
      >
        <Icon
          testID={testID ? `${testID}-icon-${presentation.iconName}` : undefined}
          name={presentation.iconName}
          size={ICON_SIZE[size]}
          color={presentation.fg}
        />
      </View>
      <Text
        style={
          isLarge
            ? [styles.largeLabel, { color: presentation.fg }]
            : [styles.smallLabel, { color: colors.textPrimary }]
        }
      >
        {presentation.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  largeContainer: {
    alignItems: 'center',
    gap: SPACING.md,
  },
  smallContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  disc: {
    borderRadius: RADIUS.iconDisc,
    alignItems: 'center',
    justifyContent: 'center',
  },
  largeLabel: {
    ...TYPOGRAPHY.resultTitle,
    textAlign: 'center',
  },
  smallLabel: {
    ...TYPOGRAPHY.bodyStrong,
    flexShrink: 1,
  },
});
