import { act, render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { Text } from 'react-native';

import { hydrateAppSettingsFromStorage, useAppSettings } from '../../src/settings/settingsStore';
import {
  ThemeProvider,
  buildTheme,
  resolveColorScheme,
  useTheme,
} from '../../src/theme/ThemeProvider';
import { SEMANTIC_COLORS, STATUS_COLORS } from '../../src/theme/tokens';

let mockSystemColorScheme: 'light' | 'dark' | null = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystemColorScheme,
}));

function ColorSchemeProbe() {
  const theme = useTheme();
  return <Text testID="probe">{`${theme.colorScheme} ${theme.colors.background}`}</Text>;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <ThemeProvider>{children}</ThemeProvider>
);

describe('resolveColorScheme', () => {
  it.each([
    ['system', 'dark', 'dark'],
    ['system', 'light', 'light'],
    ['system', null, 'light'],
    ['system', 'unspecified', 'light'],
    ['light', 'dark', 'light'],
    ['dark', 'light', 'dark'],
    ['dark', null, 'dark'],
  ] as const)('preference %s with system %s resolves to %s', (preference, system, expected) => {
    expect(resolveColorScheme(preference, system)).toBe(expected);
  });
});

describe('ThemeProvider', () => {
  beforeEach(() => {
    hydrateAppSettingsFromStorage();
    mockSystemColorScheme = 'light';
  });

  it('follows the system colour scheme by default', async () => {
    mockSystemColorScheme = 'dark';
    await render(<ColorSchemeProbe />, { wrapper });
    expect(screen.getByTestId('probe')).toHaveTextContent(
      `dark ${SEMANTIC_COLORS.dark.background}`,
    );
  });

  it('respects a light override even when the system is dark', async () => {
    mockSystemColorScheme = 'dark';
    useAppSettings.getState().updateSetting('themePreference', 'light');
    await render(<ColorSchemeProbe />, { wrapper });
    expect(screen.getByTestId('probe')).toHaveTextContent(
      `light ${SEMANTIC_COLORS.light.background}`,
    );
  });

  it('respects a dark override even when the system is light', async () => {
    useAppSettings.getState().updateSetting('themePreference', 'dark');
    await render(<ColorSchemeProbe />, { wrapper });
    expect(screen.getByTestId('probe')).toHaveTextContent(
      `dark ${SEMANTIC_COLORS.dark.background}`,
    );
  });

  it('re-renders when the Settings override changes', async () => {
    await render(<ColorSchemeProbe />, { wrapper });
    expect(screen.getByTestId('probe')).toHaveTextContent(/^light/);

    await act(async () => {
      useAppSettings.getState().updateSetting('themePreference', 'dark');
    });

    expect(screen.getByTestId('probe')).toHaveTextContent(/^dark/);
  });

  it('exposes status colours for the resolved scheme', async () => {
    useAppSettings.getState().updateSetting('themePreference', 'dark');
    const { result } = await renderHook(() => useTheme(), { wrapper });
    expect(result.current).toEqual(buildTheme('dark'));
    expect(result.current.statusColors).toBe(STATUS_COLORS.dark);
  });

  it('throws when useTheme is used without a provider', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<ColorSchemeProbe />)).rejects.toThrow(/inside <ThemeProvider>/);
  });
});
