import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';

import { useTheme } from '../theme/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING } from '../theme/tokens';

export interface CardProps {
  children: ReactNode;
  /** Layout overrides only (e.g. padding for row groups); colours come from the theme. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Outlined surface (no shadow), radius 16, padding 16. */
export function Card({ children, style, testID }: CardProps) {
  const { colors } = useTheme();
  return (
    <View
      testID={testID}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}
    >
      {children}
    </View>
  );
}

/** Hairline divider between grouped rows inside a Card. */
export function CardDivider() {
  const { colors } = useTheme();
  return (
    <View
      testID="card-divider"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.divider, { backgroundColor: colors.border }]}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.card,
    padding: SPACING.md,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
});
