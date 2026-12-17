// Shared frame of the three onboarding screens (DESIGN.md "Activation, Lock, Revoked"; mockup
// activation-flow.png): Forest header, centred icon disc, title, supporting copy, then the step's
// own content and its actions at the bottom. Scrolls, so large Dynamic Type sizes reflow.
import { useEffect, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useTheme } from '../../theme/ThemeProvider';
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens';

const ICON_DISC_DIAMETER = 96;
const ICON_SIZE = 48;

export interface OnboardingStepLayoutProps {
  iconName: IconName;
  title: string;
  /** Shown under the title in the section style, e.g. the club name. */
  subtitle?: string;
  supportingText?: string;
  children?: ReactNode;
  /** Buttons pinned under the content. */
  actions: ReactNode;
  testID?: string;
}

export function OnboardingStepLayout({
  iconName,
  title,
  subtitle,
  supportingText,
  children,
  actions,
  testID,
}: OnboardingStepLayoutProps) {
  const { colors, statusColors } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();

  return (
    <KeyboardAvoidingView
      testID={testID}
      style={[styles.screen, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScreenHeader />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: safeAreaInsets.bottom + SPACING.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.intro}>
          {/* The mint disc of the mockup: the valid tint keeps AA contrast with accent in both themes. */}
          <View style={[styles.iconDisc, { backgroundColor: statusColors.valid.tint }]}>
            <Icon name={iconName} size={ICON_SIZE} color={colors.accent} />
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
            {title}
          </Text>
          {subtitle !== undefined && (
            <Text style={[styles.subtitle, { color: colors.textPrimary }]}>{subtitle}</Text>
          )}
          {supportingText !== undefined && (
            <Text style={[styles.supportingText, { color: colors.textSecondary }]}>
              {supportingText}
            </Text>
          )}
        </View>
        {children}
        <View style={styles.actions}>{actions}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export interface OnboardingInlineMessageProps {
  message: string;
  tone: 'error' | 'info';
  testID?: string;
}

/**
 * Inline text with an icon (DESIGN.md: errors show inline text with an icon). Errors are announced:
 * Android via the live region; iOS ignores live regions, so VoiceOver gets an explicit announcement
 * whenever an error message appears or changes. Info messages are only read in focus order.
 */
export function OnboardingInlineMessage({ message, tone, testID }: OnboardingInlineMessageProps) {
  const { colors } = useTheme();
  useEffect(() => {
    if (tone === 'error' && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message, tone]);
  const messageColor = tone === 'error' ? colors.danger : colors.textSecondary;
  return (
    <View
      testID={testID}
      style={styles.inlineMessage}
      accessible
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      accessibilityLabel={message}
      accessibilityLiveRegion="polite"
    >
      <Icon
        name={tone === 'error' ? 'alert-circle-outline' : 'information-circle-outline'}
        size={20}
        color={messageColor}
      />
      <Text style={[styles.inlineMessageText, { color: messageColor }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: SPACING.xl,
    gap: SPACING.lg,
  },
  intro: {
    alignItems: 'center',
    gap: SPACING.md,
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
  subtitle: {
    ...TYPOGRAPHY.section,
    textAlign: 'center',
  },
  supportingText: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
  actions: {
    marginTop: 'auto',
    gap: SPACING.sm,
  },
  inlineMessage: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  inlineMessageText: {
    ...TYPOGRAPHY.body,
    flexShrink: 1,
  },
});
