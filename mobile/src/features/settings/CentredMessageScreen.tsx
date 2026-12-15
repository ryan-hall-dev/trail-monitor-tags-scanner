// Shared layout for the blocking full-screen states (DESIGN.md "Activation, Lock, Revoked"): brand
// mark, centred icon disc, title, supporting copy, an optional inline message and the actions at the
// bottom. Sits on the canvas (no Forest band), matching the root layout's status bar choice. Shows
// no personal data: these screens can appear before unlock.
import type { ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BRAND_NAME,
  BRAND_SYMBOL_ASPECT_RATIO,
  BRAND_SYMBOL_IMAGE,
} from '../../components/brandSymbol';
import { Icon, type IconName } from '../../components/Icon';
import { useTheme } from '../../theme/ThemeProvider';
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { InlineMessage } from './InlineMessage';

const BRAND_SYMBOL_HEIGHT = 32;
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
    <View
      testID={testID}
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: safeAreaInsets.top + SPACING.md,
          paddingBottom: safeAreaInsets.bottom + SPACING.md,
        },
      ]}
    >
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={BRAND_NAME}
        style={styles.brandRow}
      >
        <Image
          source={BRAND_SYMBOL_IMAGE}
          resizeMode="contain"
          style={[styles.brandSymbol, { tintColor: colors.accent }]}
        />
        <Text style={[styles.brandName, { color: colors.textPrimary }]}>{BRAND_NAME}</Text>
      </View>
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
      <View style={styles.actions}>{actions}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: SPACING.screenHorizontal,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  brandSymbol: {
    height: BRAND_SYMBOL_HEIGHT,
    width: BRAND_SYMBOL_HEIGHT * BRAND_SYMBOL_ASPECT_RATIO,
  },
  brandName: {
    ...TYPOGRAPHY.section,
    flexShrink: 1,
  },
  content: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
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
  },
});
