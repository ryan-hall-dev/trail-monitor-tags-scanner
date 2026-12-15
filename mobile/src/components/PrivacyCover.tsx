import { Image, StyleSheet, View } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import { BRAND_NAME, BRAND_SYMBOL_ASPECT_RATIO, BRAND_SYMBOL_IMAGE } from './brandSymbol';

const BRAND_SYMBOL_HEIGHT = 120;

export const PRIVACY_COVER_TEST_ID = 'privacy-cover';

/**
 * Full-screen opaque cover with the brand symbol. Render it last (on top) while the app is
 * inactive/backgrounded or locked so no rider data or camera frame is visible or announced.
 */
export function PrivacyCover() {
  const { colors } = useTheme();
  return (
    <View
      testID={PRIVACY_COVER_TEST_ID}
      accessibilityViewIsModal
      style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.background }]}
    >
      <Image
        source={BRAND_SYMBOL_IMAGE}
        accessible
        accessibilityRole="image"
        accessibilityLabel={BRAND_NAME}
        resizeMode="contain"
        style={[styles.brandSymbol, { tintColor: colors.accent }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    alignItems: 'center',
    justifyContent: 'center',
    // Above any sibling content, including the camera preview.
    zIndex: 1000,
    elevation: 1000,
  },
  brandSymbol: {
    height: BRAND_SYMBOL_HEIGHT,
    width: BRAND_SYMBOL_HEIGHT * BRAND_SYMBOL_ASPECT_RATIO,
  },
});
