import type { ReactNode } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../theme/ThemeProvider';
import { HEADER_MAX_FONT_SIZE_MULTIPLIER, SPACING, TYPOGRAPHY } from '../theme/tokens';
import { BRAND_NAME, BRAND_SYMBOL_ASPECT_RATIO, BRAND_SYMBOL_IMAGE } from './brandSymbol';

const BRAND_SYMBOL_HEIGHT = 32;

export interface ScreenHeaderProps {
  clubName?: string;
  /** Shown on the club row, e.g. the Scan screen's ConnectivityPill. Club name then aligns left. */
  accessory?: ReactNode;
  testID?: string;
}

/** Forest brand band with the logo in Ivory and the club name beneath. Safe-area aware. */
export function ScreenHeader({ clubName, accessory, testID }: ScreenHeaderProps) {
  const { colors } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const hasAccessory = accessory !== undefined && accessory !== null;
  const hasClubRow = clubName !== undefined || hasAccessory;

  return (
    <View
      testID={testID}
      style={[
        styles.band,
        { backgroundColor: colors.headerBackground, paddingTop: safeAreaInsets.top + SPACING.sm },
      ]}
    >
      <View
        style={styles.brandRow}
        accessible
        accessibilityRole="image"
        accessibilityLabel={BRAND_NAME}
      >
        <Image
          source={BRAND_SYMBOL_IMAGE}
          style={[styles.brandSymbol, { tintColor: colors.onHeader }]}
          resizeMode="contain"
        />
        <Text
          maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
          style={[styles.brandName, { color: colors.onHeader }]}
        >
          {BRAND_NAME}
        </Text>
      </View>
      {hasClubRow && (
        <View
          style={[
            styles.clubRow,
            hasAccessory ? styles.clubRowWithAccessory : styles.clubRowCentred,
          ]}
        >
          {clubName !== undefined && (
            <Text
              maxFontSizeMultiplier={HEADER_MAX_FONT_SIZE_MULTIPLIER}
              style={[styles.clubName, { color: colors.onHeader }]}
            >
              {clubName}
            </Text>
          )}
          {accessory}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingBottom: SPACING.md,
    gap: SPACING.sm,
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
  clubRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  clubRowCentred: {
    justifyContent: 'center',
  },
  clubRowWithAccessory: {
    justifyContent: 'space-between',
  },
  clubName: {
    ...TYPOGRAPHY.bodyStrong,
    flexShrink: 1,
  },
});
