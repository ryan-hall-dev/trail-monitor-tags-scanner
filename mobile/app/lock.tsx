// Placeholder until plan task 4b.4 builds this screen.
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../src/components/Button';
import { unlockApp } from '../src/session/appLock';
import { useTheme } from '../src/theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../src/theme/tokens';

export default function LockPlaceholderScreen() {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        Locked
      </Text>
      <Button label="Unlock" onPress={() => void unlockApp('Unlock Trail Monitor Tags')} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  title: { ...TYPOGRAPHY.title, textAlign: 'center' },
});
