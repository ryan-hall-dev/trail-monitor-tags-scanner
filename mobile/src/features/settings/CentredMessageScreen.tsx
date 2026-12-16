// Shared layout for the blocking full-screen states (DESIGN.md "Activation, Lock, Revoked"; mockup
// manual-entry-lock-revoked.png): Forest header band, centred icon disc, title, supporting copy, an
// optional inline message and the actions at the bottom. The header shows no club name: these
// screens show no personal data, as they can appear before unlock.
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useTheme } from '../../theme/ThemeProvider';
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { InlineMessage } from './InlineMessage';

export const CENTRED_MESSAGE_HEADER_TEST_ID = 'centred-message-header';

const ICON_DISC_SIZE = 120;
const ICON_SIZE = 56;

/** 'accent': lock, passcode. 'danger': access revoked. */
export type CentredMessageTone = 'accent' | 'danger';

export interface CentredMessageScreenProps {
  iconName: IconName;
  tone: CentredMessageTone;
  title: string;
  bodyParagraphs: readonly string[];
  /** Inline error/notice, e.g. a failed unlock. */
  statusMessage?: string;
  /** The buttons, primary first. */
  actions: ReactNode;
  testID?: string;
}

export function CentredMessageScreen({
  iconName,
  tone,
  title,
  bodyParagraphs,
  statusMessage,
  actions,
  testID,
}: CentredMessageScreenProps) {
  const { colors, statusColors } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  // The status tints are the only light disc colours in the palette: valid's mint tint for the
  // accent tone (as in the mockups) and revoked's red tint for the danger tone.
  const iconDiscColor = tone === 'danger' ? statusColors.revoked.tint : statusColors.valid.tint;
  const iconColor = tone === 'danger' ? colors.danger : colors.accent;
  const titleColor = tone === 'danger' ? colors.danger : colors.textPrimary;

  return (
    <View testID={testID} style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader testID={CENTRED_MESSAGE_HEADER_TEST_ID} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.iconDisc, { backgroundColor: iconDiscColor }]}>
          <Icon name={iconName} size={ICON_SIZE} color={iconColor} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: titleColor }]}>
          {title}
        </Text>
        {bodyParagraphs.map((paragraph) => (
          <Text key={paragraph} style={[styles.body, { color: colors.textPrimary }]}>
            {paragraph}
          </Text>
        ))}
        {statusMessage !== undefined && <InlineMessage message={statusMessage} />}
      </ScrollView>
      <View style={[styles.actions, { paddingBottom: safeAreaInsets.bottom + SPACING.md }]}>
        {actions}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingVertical: SPACING.lg,
  },
  iconDisc: {
    width: ICON_DISC_SIZE,
    height: ICON_DISC_SIZE,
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
  actions: {
    gap: SPACING.sm,
    paddingHorizontal: SPACING.screenHorizontal,
  },
});
