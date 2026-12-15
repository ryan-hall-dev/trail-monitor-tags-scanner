// The app's tintable icon set: Ionicons from @expo/vector-icons (DESIGN.md names icons by their
// Ionicons name). IconName is a curated subset, checked against the Ionicons glyph map, so a typo
// or a removed glyph fails the typecheck instead of rendering a "?" box.
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

export const ICON_NAMES = [
  // Status (DESIGN.md section 4)
  'checkmark',
  'time-outline',
  'ban-outline',
  'help-outline',
  'warning-outline',
  // Tabs (DESIGN.md section 8)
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
  /** Icons are decorative by default (a text label sits beside them). Set to announce the icon. */
  accessibilityLabel?: string;
  testID?: string;
}

export function Icon({ name, size, color, accessibilityLabel, testID }: IconProps) {
  const isDecorative = accessibilityLabel === undefined;
  return (
    <Ionicons
      testID={testID}
      name={name}
      size={size}
      color={color}
      // Icon glyphs keep their designed size; the text beside them carries Dynamic Type.
      allowFontScaling={false}
      accessible={!isDecorative}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={isDecorative ? undefined : 'image'}
      accessibilityElementsHidden={isDecorative}
      importantForAccessibility={isDecorative ? 'no-hide-descendants' : 'yes'}
    />
  );
}
