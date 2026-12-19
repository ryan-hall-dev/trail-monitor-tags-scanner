// The app's tintable icon set: Ionicons from @expo/vector-icons (DESIGN.md names icons by their
// Ionicons name). IconName is a curated subset, checked against the Ionicons glyph map, so a typo
// or a removed glyph fails the typecheck instead of rendering a "?" box.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { View } from 'react-native';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

export const ICON_NAMES = [
  // Status (DESIGN.md section 4)
  'checkmark',
  'time-outline',
  'ban-outline',
  'help-outline',
  'warning-outline',
  // Offline result badge (DESIGN.md "Result panel")
  'cloud-offline-outline',
  // Tabs (DESIGN.md section 8)
  'home-outline',
  'home',
  'scan-outline',
  'scan',
  'time',
  'settings-outline',
  'settings',
  // Scan screen, results, emergency, settings, lock and onboarding
  'sync-outline',
  'refresh',
  'chevron-forward',
  'ellipse',
  'heart',
  'heart-outline',
  'lock-closed',
  'lock-closed-outline',
  'flashlight',
  'flashlight-outline',
  'flash-off',
  'person',
  'person-outline',
  'call',
  'call-outline',
  'shield-checkmark',
  'shield-outline',
  'camera-outline',
  'key-outline',
  'phone-portrait-outline',
  'people-outline',
  'cloud-download-outline',
  'volume-high-outline',
  'pulse-outline',
  'sunny-outline',
  'moon-outline',
  'contrast-outline',
  'information-circle-outline',
  'alert-circle-outline',
  'power-outline',
  'close',
] as const satisfies readonly IoniconName[];

export type IconName = (typeof ICON_NAMES)[number];

export interface IconProps {
  name: IconName;
  size: number;
  color: string;
  /**
   * Icons are decorative by default (a text label sits beside them) and then fully hidden from
   * VoiceOver and the accessibility tree. Set to announce the icon as an image.
   */
  accessibilityLabel?: string;
  testID?: string;
}

export function Icon({ name, size, color, accessibilityLabel, testID }: IconProps) {
  if (accessibilityLabel !== undefined) {
    return (
      <Ionicons
        testID={testID}
        name={name}
        size={size}
        color={color}
        // Icon glyphs keep the size they are given; callers scale it with Dynamic Type if needed.
        allowFontScaling={false}
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="image"
      />
    );
  }
  // The glyph is a Text, and iOS does not reliably hide a Text from the accessibility tree (it
  // surfaced as a separate element with the glyph as its label). A hidden wrapper View hides it
  // and everything inside; collapsable={false} stops Fabric from flattening the wrapper away.
  return (
    <View
      collapsable={false}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Ionicons
        testID={testID}
        name={name}
        size={size}
        color={color}
        allowFontScaling={false}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </View>
  );
}
