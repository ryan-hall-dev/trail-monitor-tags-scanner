// Which scan statuses may show personal data (plan Decisions, Q6/Q7). The one source of truth for
// the result panel, the emergency screen and History rows.
import type { ScanStatus } from './types';

const STATUSES_ALLOWING_PERSONAL_DATA: ReadonlySet<ScanStatus> = new Set<ScanStatus>([
  'valid',
  'expired',
  'revoked',
]);

/**
 * True for Valid / Expired / Revoked: the rider, club and emergency contact may be shown. Unable to
 * verify and Invalid QR never show personal data.
 */
export function scanStatusAllowsPersonalData(status: ScanStatus): boolean {
  return STATUSES_ALLOWING_PERSONAL_DATA.has(status);
}
