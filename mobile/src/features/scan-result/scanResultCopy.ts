// Copy for the result panel (DESIGN.md "Result panel"). Pure functions, so the panel and its tests
// share one source of truth. Unable to verify and Invalid QR copy never includes personal data (Q7).
import { formatLocalHoursMinutes } from '../../components/ConnectivityPill';
import { scanStatusAllowsPersonalData } from '../../domain/scanStatusRules';
import type { ScanResult, UnableToVerifyReason } from '../../domain/types';
import { STATUS_LABELS } from '../../theme/statusPresentation';

export const VALID_AUTO_RESET_SECONDS = 3;

export type NoPersonalDataNextAction = 'sync_now' | 'scan_next';

export interface NoPersonalDataExplanation {
  title: string;
  detail: string;
  nextAction: NoPersonalDataNextAction;
}

export const UNABLE_TO_VERIFY_EXPLANATION_BY_REASON: Readonly<
  Record<UnableToVerifyReason, NoPersonalDataExplanation>
> = {
  unknown_tag: {
    title: 'Tag not recognised',
    detail: "This tag is not on this club's roster.",
    nextAction: 'scan_next',
  },
  roster_expired: {
    title: 'Offline roster has expired',
    detail: 'Reconnect and sync to refresh the roster.',
    nextAction: 'sync_now',
  },
  no_roster: {
    title: 'No roster on this device',
    detail: 'Connect and sync to download the roster.',
    nextAction: 'sync_now',
  },
  connection_failed: {
    title: 'Couldn’t verify — no connection',
    detail: 'Check the connection, then sync.',
    nextAction: 'sync_now',
  },
  unrecognised_status: {
    title: 'Unrecognised tag status',
    detail: "Check this rider's tag with the club.",
    nextAction: 'scan_next',
  },
};

export const INVALID_QR_EXPLANATION: NoPersonalDataExplanation = {
  title: 'This isn’t a Trail Monitor Tags code',
  detail: 'Scan the QR code on a Trail Monitor Tags tag.',
  nextAction: 'scan_next',
};

// verifyScan always sets a reason; if one is ever missing the panel still fails safe (no data).
const UNABLE_TO_VERIFY_WITHOUT_REASON_EXPLANATION: NoPersonalDataExplanation = {
  title: 'Couldn\u2019t verify this tag',
  detail: "Scan again, or check this rider's tag with the club.",
  nextAction: 'scan_next',
};

/** The reason panel for unable_to_verify / invalid_qr. Throws for statuses that have no reason. */
export function getNoPersonalDataExplanation(scanResult: ScanResult): NoPersonalDataExplanation {
  if (scanResult.status === 'invalid_qr') return INVALID_QR_EXPLANATION;
  if (scanResult.status !== 'unable_to_verify') {
    throw new Error(`No reason explanation for status ${scanResult.status}.`);
  }
  if (scanResult.reason === undefined) return UNABLE_TO_VERIFY_WITHOUT_REASON_EXPLANATION;
  return UNABLE_TO_VERIFY_EXPLANATION_BY_REASON[scanResult.reason];
}

const MONTH_ABBREVIATIONS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * "31 Dec 2027" for a YYYY-MM-DD date (read as a calendar date, no time zone shift) or a full ISO
 * timestamp (local date). An unparseable value is shown as sent rather than hidden.
 */
export function formatMembershipDate(membershipValidUntil: string): string {
  const dateOnlyMatch = DATE_ONLY_PATTERN.exec(membershipValidUntil);
  const date = dateOnlyMatch
    ? new Date(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3]))
    : new Date(membershipValidUntil);
  if (Number.isNaN(date.getTime())) return membershipValidUntil;
  return `${date.getDate()} ${MONTH_ABBREVIATIONS[date.getMonth()]} ${date.getFullYear()}`;
}

/** The one detail line under the rider (membership date, or the revoked notice). */
export function describeRiderDetailLine(scanResult: ScanResult): string | undefined {
  if (scanResult.status === 'revoked') return 'Tag revoked';
  if (scanResult.membershipValidUntil === undefined) return undefined;
  const membershipDate = formatMembershipDate(scanResult.membershipValidUntil);
  return scanResult.status === 'expired'
    ? `Expired ${membershipDate}`
    : `Membership valid until ${membershipDate}`;
}

export function describeOfflineVerification(rosterSyncedAt: string | undefined): string {
  return rosterSyncedAt === undefined
    ? 'Verified offline'
    : `Verified offline · synced ${formatLocalHoursMinutes(rosterSyncedAt)}`;
}

export function describePreviouslyScanned(previouslyScannedAt: string): string {
  return `Previously scanned today ${formatLocalHoursMinutes(previouslyScannedAt)}`;
}

export function describeAutoResetCountdown(secondsRemaining: number): string {
  return `Scanning again in ${secondsRemaining}…`;
}

/** VoiceOver announcement: "<Status>. <Rider name>. <detail>." Rider name only where allowed. */
export function buildResultAnnouncement(scanResult: ScanResult): string {
  const announcementParts: string[] = [STATUS_LABELS[scanResult.status]];
  if (scanStatusAllowsPersonalData(scanResult.status)) {
    if (scanResult.riderName !== undefined) announcementParts.push(scanResult.riderName);
    const riderDetailLine = describeRiderDetailLine(scanResult);
    if (riderDetailLine !== undefined) announcementParts.push(riderDetailLine);
    if (scanResult.source === 'offline') announcementParts.push('Verified offline');
  } else {
    announcementParts.push(getNoPersonalDataExplanation(scanResult).title);
  }
  if (scanResult.status === 'valid') {
    announcementParts.push(`Scanning again in ${VALID_AUTO_RESET_SECONDS} seconds`);
  }
  return `${announcementParts.join('. ')}.`;
}
