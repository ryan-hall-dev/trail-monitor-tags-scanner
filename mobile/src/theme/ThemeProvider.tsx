// Resolves the active colour scheme (Settings override, else the system scheme) and provides the
// matching semantic and status colours to the tree.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import type { ScanStatus } from '../domain/types';
import { useAppSettings } from '../settings/settingsStore';
import type { ThemePreference } from '../storage/settingsStorage';
import {
  SEMANTIC_COLORS,
  STATUS_COLORS,
  type ColorSchemeName,
  type SemanticColors,
  type StatusColors,
} from './tokens';

export interface Theme {
  colorScheme: ColorSchemeName;
  colors: SemanticColors;
  statusColors: Record<ScanStatus, StatusColors>;
}

/** 'light'/'dark' preferences win; 'system' follows the OS, defaulting to light when unknown. */
export function resolveColorScheme(
  themePreference: ThemePreference,
  systemColorScheme: string | null | undefined,
): ColorSchemeName {
  if (themePreference !== 'system') return themePreference;
  return systemColorScheme === 'dark' ? 'dark' : 'light';
}

export function buildTheme(colorScheme: ColorSchemeName): Theme {
  return {
    colorScheme,
    colors: SEMANTIC_COLORS[colorScheme],
    statusColors: STATUS_COLORS[colorScheme],
  };
}

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const themePreference = useAppSettings((settings) => settings.themePreference);
  const systemColorScheme = useColorScheme();
  const colorScheme = resolveColorScheme(themePreference, systemColorScheme);
  const theme = useMemo(() => buildTheme(colorScheme), [colorScheme]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** The active theme. Throws outside a ThemeProvider so a missing provider fails loudly. */
export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (theme === null) {
    throw new Error('useTheme() must be used inside <ThemeProvider>.');
  }
  return theme;
}
