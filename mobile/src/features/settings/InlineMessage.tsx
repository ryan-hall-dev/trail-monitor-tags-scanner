import { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';

import { Icon } from '../../components/Icon';
import { useTheme } from '../../theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';

export interface InlineMessageProps {
  message: string;
  testID?: string;
}

/**
 * Inline error/notice text with an icon (DESIGN.md: errors show inline text with an icon).
 * VoiceOver does not read a new alert on its own, so the message is announced when it appears or
 * changes.
 */
export function InlineMessage({ message, testID }: InlineMessageProps) {
  const { colors } = useTheme();
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="alert"
      accessibilityLabel={message}
      accessibilityLiveRegion="polite"
      style={styles.container}
    >
      <Icon name="alert-circle-outline" size={20} color={colors.textPrimary} />
      <Text style={[styles.message, { color: colors.textPrimary }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  message: {
    ...TYPOGRAPHY.support,
    flexShrink: 1,
  },
});
