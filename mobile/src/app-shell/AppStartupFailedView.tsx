// Shown instead of any route when the device session could not start (e.g. the Keychain was not
// available yet, or the encrypted database failed to open). Shows no session data: fail closed.
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { useTheme } from '../theme/ThemeProvider';
import { RADIUS, SPACING, TYPOGRAPHY } from '../theme/tokens';

const ICON_DISC_DIAMETER = 96;

export interface AppStartupFailedViewProps {
  onRetry: () => void;
}

export function AppStartupFailedView({ onRetry }: AppStartupFailedViewProps) {
  const { colors } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  return (
    <View
      testID="app-startup-failed"
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop: safeAreaInsets.top + SPACING.lg,
          paddingBottom: safeAreaInsets.bottom + SPACING.lg,
        },
      ]}
    >
      <View style={[styles.iconDisc, { backgroundColor: colors.surface }]}>
        <Icon name="alert-circle-outline" size={48} color={colors.danger} />
      </View>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        Couldn’t start
      </Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>
        Unlock your iPhone and try again. If this keeps happening, close and reopen the app.
      </Text>
      <Button label="Try again" onPress={onRetry} leadingIconName="refresh" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.screenHorizontal,
  },
  iconDisc: {
    width: ICON_DISC_DIAMETER,
    height: ICON_DISC_DIAMETER,
    borderRadius: RADIUS.iconDisc,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...TYPOGRAPHY.title,
    textAlign: 'center',
  },
  body: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
});
