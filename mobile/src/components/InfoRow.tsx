import { Pressable, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import { PRESSED_OPACITY, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '../theme/tokens';
import { Icon, type IconName } from './Icon';

interface InfoRowBaseProps {
  label: string;
  value?: string;
  leadingIconName?: IconName;
  accessibilityHint?: string;
  testID?: string;
}

/** Static label/value row. */
interface StaticInfoRowProps extends InfoRowBaseProps {
  onPress?: undefined;
  switchValue?: undefined;
}

/** Whole row is a button with a trailing chevron. */
interface PressableInfoRowProps extends InfoRowBaseProps {
  onPress: () => void;
  switchValue?: undefined;
}

/** Whole row toggles a switch; VoiceOver hears the switch role and on/off state. */
interface SwitchInfoRowProps extends InfoRowBaseProps {
  switchValue: boolean;
  onSwitchValueChange: (nextValue: boolean) => void;
  onPress?: undefined;
}

export type InfoRowProps = StaticInfoRowProps | PressableInfoRowProps | SwitchInfoRowProps;

/**
 * Above this Dynamic Type scale the value moves under the label, so each gets the full width and
 * a label never breaks inside a word (DESIGN.md section 9: layouts reflow, stack, no truncation).
 */
export const INFO_ROW_STACKED_FONT_SCALE_THRESHOLD = 1.3;

/** Leading icon, label, trailing value / chevron / switch. 44pt minimum height. */
export function InfoRow(props: InfoRowProps) {
  const { label, value, leadingIconName, accessibilityHint, testID } = props;
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const isStacked = fontScale > INFO_ROW_STACKED_FONT_SCALE_THRESHOLD;
  const accessibilityLabel = value === undefined ? label : `${label}, ${value}`;

  const rowContent = (
    <>
      {leadingIconName && <Icon name={leadingIconName} size={22} color={colors.textPrimary} />}
      <View style={isStacked ? styles.stackedText : styles.inlineText}>
        <Text
          style={[isStacked ? styles.stackedLabel : styles.label, { color: colors.textPrimary }]}
        >
          {label}
        </Text>
        {value !== undefined && (
          <Text
            style={[
              isStacked ? styles.stackedValue : styles.value,
              { color: colors.textSecondary },
            ]}
          >
            {value}
          </Text>
        )}
      </View>
      {props.switchValue !== undefined && (
        <Switch
          value={props.switchValue}
          onValueChange={props.onSwitchValueChange}
          trackColor={{ true: colors.accent, false: colors.border }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      )}
      {props.onPress !== undefined && (
        <Icon name="chevron-forward" size={24} color={colors.textSecondary} />
      )}
    </>
  );

  if (props.switchValue !== undefined) {
    const { switchValue, onSwitchValueChange } = props;
    return (
      <Pressable
        testID={testID}
        onPress={() => onSwitchValueChange(!switchValue)}
        accessibilityRole="switch"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ checked: switchValue }}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        {rowContent}
      </Pressable>
    );
  }

  if (props.onPress !== undefined) {
    return (
      <Pressable
        testID={testID}
        onPress={props.onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        {rowContent}
      </Pressable>
    );
  }

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={styles.row}
    >
      {rowContent}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: TOUCH_TARGET.minimum,
    paddingVertical: SPACING.sm,
  },
  inlineText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  stackedText: {
    flex: 1,
    gap: SPACING.xs,
  },
  label: {
    ...TYPOGRAPHY.bodyStrong,
    flex: 1,
  },
  stackedLabel: {
    ...TYPOGRAPHY.bodyStrong,
  },
  value: {
    ...TYPOGRAPHY.body,
    flexShrink: 1,
    textAlign: 'right',
  },
  stackedValue: {
    ...TYPOGRAPHY.body,
  },
  pressed: {
    opacity: PRESSED_OPACITY,
  },
});
