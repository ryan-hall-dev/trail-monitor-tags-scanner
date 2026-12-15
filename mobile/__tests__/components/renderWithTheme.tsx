// Test helper (not a test file): renders UI inside the ThemeProvider with a forced colour scheme and
// a SafeAreaProvider, as the app root will.
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useAppSettings } from '../../src/settings/settingsStore';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import type { ColorSchemeName } from '../../src/theme/tokens';

export const COLOR_SCHEMES: readonly ColorSchemeName[] = ['light', 'dark'];

export const TEST_SAFE_AREA_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

export async function renderWithTheme(ui: ReactElement, colorScheme: ColorSchemeName) {
  useAppSettings.getState().updateSetting('themePreference', colorScheme);
  return render(
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>{ui}</ThemeProvider>
    </SafeAreaProvider>,
  );
}
