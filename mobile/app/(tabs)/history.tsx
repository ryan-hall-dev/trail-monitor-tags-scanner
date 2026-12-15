// Placeholder until plan task 4b.3 builds the History screen.
import { StyleSheet, Text, View } from 'react-native';

import { ScreenHeader } from '../../src/components/ScreenHeader';
import { selectClubName, useSessionStore } from '../../src/session/sessionStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../src/theme/tokens';

export default function HistoryTabPlaceholderScreen() {
  const { colors } = useTheme();
  const clubName = useSessionStore(selectClubName);
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScreenHeader clubName={clubName} />
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        History
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  title: { ...TYPOGRAPHY.title, padding: SPACING.screenHorizontal },
});
