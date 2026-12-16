import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { useTheme, type Theme } from '../theme/ThemeProvider';
import {
  BORDER_WIDTH,
  PRESSED_OPACITY,
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../theme/tokens';
import { Icon, type IconName } from './Icon';

/** Leading icon size at the default text size; it grows with Dynamic Type like the label. */
export const BUTTON_ICON_BASE_SIZE = 20;

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'ghost';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  leadingIconName?: IconName;
  /** Shows a spinner, sets accessibility busy and ignores presses. */
  isLoading?: boolean;
  isDisabled?: boolean;
  /** Defaults to `label`. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

interface VariantColors {
  backgroundColor: string;
  borderColor: string;
  labelColor: string;
}

function getVariantColors(variant: ButtonVariant, colors: Theme['colors']): VariantColors {
  switch (variant) {
    case 'primary':
      return {
        backgroundColor: colors.accent,
        borderColor: colors.accent,
        labelColor: colors.onAccent,
      };
    case 'secondary':
      return {
        backgroundColor: 'transparent',
        borderColor: colors.secondaryButtonBorder,
        labelColor: colors.accent,
      };
    case 'destructive':
      return {
        backgroundColor: 'transparent',
        borderColor: colors.danger,
        labelColor: colors.danger,
      };
    case 'ghost':
      return {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        labelColor: colors.accent,
      };
  }
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  leadingIconName,
  isLoading = false,
  isDisabled = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const variantColors = getVariantColors(variant, colors);
  const isInteractionBlocked = isDisabled || isLoading;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={isInteractionBlocked}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isInteractionBlocked, busy: isLoading }}
      style={({ pressed }) => [
        styles.container,
        variant === 'ghost' ? styles.ghostContainer : styles.filledOrOutlinedContainer,
        {
          backgroundColor: variantColors.backgroundColor,
          borderColor: variantColors.borderColor,
        },
        isDisabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.content}>
        {isLoading ? (
          <ActivityIndicator
            testID={testID ? `${testID}-spinner` : undefined}
            color={variantColors.labelColor}
          />
        ) : (
          leadingIconName && (
            <Icon
              testID={testID ? `${testID}-icon` : undefined}
              name={leadingIconName}
              size={Math.round(BUTTON_ICON_BASE_SIZE * fontScale)}
              color={variantColors.labelColor}
            />
          )
        )}
        <Text style={[styles.label, { color: variantColors.labelColor }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.button,
    borderWidth: BORDER_WIDTH.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  filledOrOutlinedContainer: {
    minHeight: TOUCH_TARGET.primaryControl,
  },
  ghostContainer: {
    minHeight: TOUCH_TARGET.minimum,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    flexShrink: 1,
  },
  label: {
    ...TYPOGRAPHY.bodyStrong,
    textAlign: 'center',
    flexShrink: 1,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
});
