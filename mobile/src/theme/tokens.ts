// Design tokens from DESIGN.md (sections 3 to 6). Components read colours through useTheme() and the
// scales below; never hard-code hex values in components.
import type { TextStyle } from 'react-native';

import type { ScanStatus } from '../domain/types';

export type ColorSchemeName = 'light' | 'dark';

/** Brand palette (Brand/Trail-Monitor-Tags.css). Prefer the semantic tokens below. */
export const BRAND_PALETTE = {
  forest: '#06452D',
  mint: '#86EDA4',
  ivory: '#FFFCF3',
  night: '#06291F',
  pine: '#103D30',
  white: '#FFFFFF',
} as const;

export interface SemanticColors {
  background: string;
  surface: string;
  headerBackground: string;
  onHeader: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  onAccent: string;
  border: string;
  secondaryButtonBorder: string;
  danger: string;
  scannerFrame: string;
  overlayScrim: string;
  focusRing: string;
}

export const SEMANTIC_COLORS: Record<ColorSchemeName, SemanticColors> = {
  light: {
    background: '#FFFCF3',
    surface: '#FFFFFF',
    headerBackground: '#06452D',
    onHeader: '#FFFCF3',
    textPrimary: '#06291F',
    textSecondary: '#4A5F56',
    accent: '#06452D',
    onAccent: '#FFFFFF',
    border: '#5F7F6F',
    secondaryButtonBorder: '#06452D',
    danger: '#B91C1C',
    scannerFrame: '#86EDA4',
    overlayScrim: 'rgba(6,41,31,0.6)',
    focusRing: '#06452D',
  },
  dark: {
    background: '#06291F',
    surface: '#103D30',
    headerBackground: '#06452D',
    onHeader: '#FFFCF3',
    textPrimary: '#FFFCF3',
    textSecondary: '#B9CCC2',
    accent: '#86EDA4',
    onAccent: '#06291F',
    border: '#3E7A63',
    secondaryButtonBorder: '#86EDA4',
    danger: '#FF8A80',
    scannerFrame: '#86EDA4',
    overlayScrim: 'rgba(6,41,31,0.8)',
    focusRing: '#86EDA4',
  },
};

/** `fg`: icon, title and text on canvas. `tint`: icon disc / background. */
export interface StatusColors {
  fg: string;
  tint: string;
}

export const STATUS_COLORS: Record<ColorSchemeName, Record<ScanStatus, StatusColors>> = {
  light: {
    valid: { fg: '#166A32', tint: '#D9F5DE' },
    expired: { fg: '#9A4507', tint: '#FDE3CC' },
    revoked: { fg: '#B91C1C', tint: '#FBD9D9' },
    unable_to_verify: { fg: '#4B5563', tint: '#E5E7EB' },
    invalid_qr: { fg: '#7A5800', tint: '#FBEBB0' },
  },
  dark: {
    valid: { fg: '#5FE08A', tint: '#134B35' },
    expired: { fg: '#FFA94D', tint: '#4A3A1F' },
    revoked: { fg: '#FF8A80', tint: '#4F2A2A' },
    unable_to_verify: { fg: '#C4CAD3', tint: '#2F4A42' },
    invalid_qr: { fg: '#FFD84D', tint: '#4A4318' },
  },
};

/** 8pt grid. */
export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  screenHorizontal: 16,
} as const;

export const RADIUS = {
  card: 16,
  button: 12,
  pill: 999,
  iconDisc: 999,
} as const;

export const BORDER_WIDTH = {
  card: 1,
} as const;

/** Elevation is none by default (outlined cards); only the PrivacyCover/modals use overlayScrim. */
export const ELEVATION = {
  none: 0,
} as const;

export const TOUCH_TARGET = {
  minimum: 44,
  primaryControl: 48,
} as const;

/** Pressed-state opacity (DESIGN.md section 10). */
export const PRESSED_OPACITY = 0.7;

/** Cap for Dynamic Type on the header and tab bar only. */
export const HEADER_MAX_FONT_SIZE_MULTIPLIER = 2;

type TypographyToken = Pick<
  TextStyle,
  'fontSize' | 'lineHeight' | 'fontWeight' | 'textTransform' | 'letterSpacing'
>;

/** Sizes are Dynamic Type base sizes; Text scales them (allowFontScaling is on by default). */
export const TYPOGRAPHY = {
  title: { fontSize: 32, lineHeight: 38, fontWeight: '700' },
  resultTitle: { fontSize: 40, lineHeight: 46, fontWeight: '700' },
  section: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  bodyStrong: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  support: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  overline: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  stat: { fontSize: 32, lineHeight: 38, fontWeight: '700' },
} as const satisfies Record<string, TypographyToken>;
