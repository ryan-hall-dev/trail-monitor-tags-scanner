// Copy for the result panel (DESIGN.md "Result panel"). Pure functions, so the panel and its tests
// share one source of truth. Unable to verify and Invalid QR copy never includes personal data (Q7).
import { formatLocalHoursMinutes } from '../../components/ConnectivityPill';
import { scanStatusAllowsPersonalData } from '../../domain/scanStatusRules';
import type { ScanResult, TagReason, UnableToVerifyReason } from '../../domain/types';
import { STATUS_LABELS } from '../../theme/statusPresentation';

const VALID_AUTO_RETURN_SECONDS = 10;
const OTHER_STATUS_AUTO_RETURN_SECONDS = 30;

/** Seconds before the result panel returns to Home: 10 for Valid, 30 for every other status. */
export function getAutoReturnSeconds(status: ScanResult['status']): number {
  return status === 'valid' ? VALID_AUTO_RETURN_SECONDS : OTHER_STATUS_AUTO_RETURN_SECONDS;
}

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
    // Online unknown tags are Invalid QR "Tag not found" now; this is only the offline roster miss.
    title: 'Not on the offline roster',
    detail: 'This tag may have been added since the last sync. Reconnect and sync to check again.',
    nextAction: 'sync_now',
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
    detail: 'Check this rider’s tag with the club.',
    nextAction: 'scan_next',
  },
  club_inactive: {
    title: 'No active clubs',
    detail: 'This scanner has no active clubs. Ask your platform admin.',
    nextAction: 'scan_next',
  },
};

export const INVALID_QR_EXPLANATION: NoPersonalDataExplanation = {
  title: 'This isn’t a Trail Monitor Tags code',
  detail: 'Scan the QR code on a Trail Monitor Tags tag.',
  nextAction: 'scan_next',
};

export const TAG_NOT_FOUND_EXPLANATION: NoPersonalDataExplanation = {
  title: 'Tag not found',
  detail: 'This tag isn’t registered with the clubs on this scanner.',
  nextAction: 'scan_next',
};

// verifyScan always sets a reason; if one is ever missing the panel still fails safe (no data).
const UNABLE_TO_VERIFY_WITHOUT_REASON_EXPLANATION: NoPersonalDataExplanation = {
  title: 'Couldn\u2019t verify this tag',
  detail: 'Scan again, or check this rider’s tag with the club.',
  nextAction: 'scan_next',
};

/** The reason panel for unable_to_verify / invalid_qr. Throws for statuses that have no reason. */
export function getNoPersonalDataExplanation(scanResult: ScanResult): NoPersonalDataExplanation {
  if (scanResult.status === 'invalid_qr') {
    return scanResult.invalidQrCause === 'tag_not_found'
      ? TAG_NOT_FOUND_EXPLANATION
      : INVALID_QR_EXPLANATION;
  }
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

export const TAG_REASON_LINES: Readonly<Record<TagReason, string>> = {
  expired: 'Tag expired',
  not_yet_valid: 'Not valid yet',
  rider_inactive: 'Subscription not active',
  rider_cancelled: 'Rider cancelled',
  tag_revoked: 'Tag revoked',
  tag_damaged: 'Tag damaged. Ask the club.',
};

/**
 * The reason line for an Expired / Revoked result. tag_status drives the screen, the reason only the
 * wording: a missing reason gives the generic line for the status.
 */
function describeTagReasonLine(scanResult: ScanResult): string {
  if (scanResult.tagReason !== undefined) return TAG_REASON_LINES[scanResult.tagReason];
  return scanResult.status === 'revoked' ? 'Tag revoked' : 'Tag expired';
}

/** The one detail line under the rider (membership date, or the Expired / Revoked reason). */
export function describeRiderDetailLine(scanResult: ScanResult): string | undefined {
  if (scanResult.status === 'expired' || scanResult.status === 'revoked') {
    return describeTagReasonLine(scanResult);
  }
  if (scanResult.membershipValidUntil === undefined) return undefined;
  return `Membership valid until ${formatMembershipDate(scanResult.membershipValidUntil)}`;
}

export function describeOfflineVerification(rosterSyncedAt: string | undefined): string {
  return rosterSyncedAt === undefined
    ? 'Verified offline'
    : `Verified offline · synced ${formatLocalHoursMinutes(rosterSyncedAt)}`;
}

/**
 * The Offline marker detail on an Unable to verify result: nothing was verified, so it only says when
 * the offline roster was last synced ("Synced 09:40"), or nothing when that time is unknown.
 */
export function describeOfflineRosterSync(rosterSyncedAt: string | undefined): string | undefined {
  return rosterSyncedAt === undefined
    ? undefined
    : `Synced ${formatLocalHoursMinutes(rosterSyncedAt)}`;
}

export function describePreviouslyScanned(previouslyScannedAt: string): string {
  return `Previously scanned today ${formatLocalHoursMinutes(previouslyScannedAt)}`;
}

export function describeAutoResetCountdown(secondsRemaining: number): string {
  return `Returning to Home in ${secondsRemaining}s`;
}

/** Shown instead of the countdown while a screen reader runs: every result then waits for Next Scan or Home. */
export const SCREEN_READER_SCAN_NEXT_PROMPT = 'Tap Next Scan to continue, or Home to leave.';

/**
 * VoiceOver announcement: "<Status>. <Rider name>. <detail>." Rider name only where allowed. Only
 * screen reader users hear it, and with a screen reader on no result auto-resets, so every
 * announcement ends with the Next Scan prompt rather than a countdown.
 */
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
  return `${announcementParts.join('. ')}. ${SCREEN_READER_SCAN_NEXT_PROMPT}`;
}
