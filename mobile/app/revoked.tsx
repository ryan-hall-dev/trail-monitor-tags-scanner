// Placeholder until plan task 4b.4 builds this screen.
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../src/components/Button';
import { acknowledgeRevokedNotice } from '../src/session/deviceSession';
import { useTheme } from '../src/theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../src/theme/tokens';

export default function RevokedPlaceholderScreen() {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        Access revoked
      </Text>
      <Button label="Enter new code" onPress={acknowledgeRevokedNotice} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  title: { ...TYPOGRAPHY.title, textAlign: 'center' },
});
