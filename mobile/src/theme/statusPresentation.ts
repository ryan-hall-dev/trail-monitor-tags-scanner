// How each ScanStatus is presented: fixed English label, icon and colours (DESIGN.md section 4).
// Colour is never the only signal, so every status carries an icon and a label.
import type { IconName } from '../components/Icon';
import type { ScanStatus } from '../domain/types';
import { STATUS_COLORS, type ColorSchemeName, type StatusColors } from './tokens';

export const SCAN_STATUSES: readonly ScanStatus[] = [
  'valid',
  'expired',
  'revoked',
  'unable_to_verify',
  'invalid_qr',
];

export const STATUS_LABELS: Record<ScanStatus, string> = {
  valid: 'Valid',
  expired: 'Expired',
  revoked: 'Revoked',
  unable_to_verify: 'Unable to verify',
  invalid_qr: 'Invalid QR',
};

/** Ionicons names (SF Symbol equivalents in DESIGN.md). */
export const STATUS_ICON_NAMES: Record<ScanStatus, IconName> = {
  valid: 'checkmark',
  expired: 'time-outline',
  revoked: 'ban-outline',
  unable_to_verify: 'help-outline',
  invalid_qr: 'warning-outline',
};

export interface StatusPresentation extends StatusColors {
  label: string;
  iconName: IconName;
}

export function getStatusPresentation(
  status: ScanStatus,
  colorScheme: ColorSchemeName,
): StatusPresentation {
  return {
    label: STATUS_LABELS[status],
    iconName: STATUS_ICON_NAMES[status],
    ...STATUS_COLORS[colorScheme][status],
  };
}
