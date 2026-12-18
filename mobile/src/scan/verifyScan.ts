// The verification engine (plan Decisions "Scan fallback", "Status mapping", "ICE button",
// "History"). One call turns a raw QR payload into the result to show and stores its snapshot.
//
// Rules:
// - A payload that is not 64 hex characters → Invalid QR (invalidQrCause 'not_a_tmt_code'). No
//   lookup, no personal data.
// - Online lookup first. 'valid' | 'expired' | 'revoked' map to the same status (tag_status alone
//   drives the status); any other backend status → Unable to verify (unrecognised_status), with no
//   personal data (fails safe).
// - The backend `reason` (lookup and roster rows) is copied into `tagReason` only when it is a known
//   TagReason and the status is expired/revoked. An unknown reason is dropped (generic line).
// - Online TagNotFoundError (unknown or other-club tag, 404) → Invalid QR (invalidQrCause
//   'tag_not_found'), history qr_id '', no fallback: the online answer is authoritative and the
//   offline roster is never read.
// - ClubInactiveError (403, the cluster has no active clubs) → Unable to verify (club_inactive), no
//   fallback to the offline roster and no wipe: the device itself is still authorised. Only 401
//   (DeviceRevokedError) wipes.
// - NetworkError / ContractError → the offline roster:
//     no roster synced                 → Unable to verify (no_roster)
//     roster valid_until <= now        → Unable to verify (roster_expired), checked on every scan
//     tag hash not in the roster       → Unable to verify (unknown_tag), stays unable_to_verify
//     found                            → the status mapping above, source 'offline'
// - 'connection_failed' is never produced here: a failed lookup always falls back to the roster, and
//   the roster's own state (no_roster / roster_expired / unknown_tag) is the more precise reason.
// - DeviceRevokedError, RequestCancelledError and any unexpected error are rethrown with nothing
//   written (the caller wipes on revocation; a cancel must never fall back).
// - Personal data (name, club, contact, membership) only ever appears on valid/expired/revoked.
//
// Every result is written to history, unless the session changed (wipe/deactivation) while the scan
// ran: then nothing is written and StaleScanSessionError is thrown so the result is never shown.
// Repository calls are made one after another, never nested (see storage/database.ts).
import * as Crypto from 'expo-crypto';

import type { ApiClient, ApiCredentials } from '../api/ApiClient';
import { ClubInactiveError, ContractError, NetworkError, TagNotFoundError } from '../api/errors';
import type {
  EmergencyContact,
  InvalidQrCause,
  ScanResult,
  ScanStatus,
  TagReason,
  UnableToVerifyReason,
  VerificationSource,
} from '../domain/types';
import { logger } from '../logging/logger';
import { findLatestTodayByQrId, insertScanSnapshot } from '../storage/historyRepository';
import { findByHash, getRosterMeta } from '../storage/rosterRepository';
import { sha256Hex } from './hash';
import { normalizeQrPayload } from './payload';

// Stored as the history qr_id of an Invalid QR scan: arbitrary scanned text is never persisted.
export const INVALID_QR_HISTORY_QR_ID = '';

export class StaleScanSessionError extends Error {
  readonly code = 'STALE_SCAN_SESSION';
  constructor() {
    super('The device session changed while the scan was being verified; nothing was stored.');
    this.name = 'StaleScanSessionError';
  }
}

export interface VerifyScanOptions {
  rawPayload: string;
  apiClient: ApiClient;
  credentials: ApiCredentials;
  /** False once the session that started the scan was wiped/replaced; checked before the write. */
  isSessionCurrent: () => boolean;
  now?: () => Date;
  signal?: AbortSignal;
}

export interface VerifiedScan {
  /** Id of the stored history row, for the `/emergency/[historyId]` route. */
  historyId: string;
  scanResult: ScanResult;
}

type ScanVerdict = Omit<ScanResult, 'qrId' | 'scannedAt' | 'previouslyScannedAt'>;

interface RiderDetails {
  tagStatus: string;
  reason?: string;
  riderName: string;
  clubName: string;
  emergencyContact?: EmergencyContact;
  membershipValidUntil?: string;
}

const STATUSES_SHOWING_RIDER_DETAILS: ReadonlySet<string> = new Set<ScanStatus>([
  'valid',
  'expired',
  'revoked',
]);

const STATUSES_SHOWING_TAG_REASON: ReadonlySet<string> = new Set<ScanStatus>([
  'expired',
  'revoked',
]);

const KNOWN_TAG_REASONS: ReadonlySet<string> = new Set<TagReason>([
  'expired',
  'not_yet_valid',
  'rider_inactive',
  'rider_cancelled',
  'tag_revoked',
  'tag_damaged',
]);

function knownTagReasonOrUndefined(riderDetails: RiderDetails): TagReason | undefined {
  const { reason, tagStatus } = riderDetails;
  if (reason === undefined || !STATUSES_SHOWING_TAG_REASON.has(tagStatus)) return undefined;
  return KNOWN_TAG_REASONS.has(reason) ? (reason as TagReason) : undefined;
}

function invalidQr(invalidQrCause: InvalidQrCause): ScanVerdict {
  return { status: 'invalid_qr', invalidQrCause };
}

function unableToVerify(reason: UnableToVerifyReason, source: VerificationSource): ScanVerdict {
  return { status: 'unable_to_verify', reason, source };
}

function verdictFromRiderDetails(
  riderDetails: RiderDetails,
  source: VerificationSource,
  rosterSyncedAt?: string,
): ScanVerdict {
  if (!STATUSES_SHOWING_RIDER_DETAILS.has(riderDetails.tagStatus)) {
    logger.warn('scan.unrecognised_tag_status', { source });
    return unableToVerify('unrecognised_status', source);
  }
  const tagReason = knownTagReasonOrUndefined(riderDetails);
  return {
    status: riderDetails.tagStatus as ScanStatus,
    ...(tagReason === undefined ? {} : { tagReason }),
    source,
    riderName: riderDetails.riderName,
    clubName: riderDetails.clubName,
    ...(riderDetails.emergencyContact === undefined
      ? {}
      : { emergencyContact: riderDetails.emergencyContact }),
    ...(riderDetails.membershipValidUntil === undefined
      ? {}
      : { membershipValidUntil: riderDetails.membershipValidUntil }),
    ...(rosterSyncedAt === undefined ? {} : { rosterSyncedAt }),
  };
}

async function verifyWithOfflineRoster(qrId: string, now: () => Date): Promise<ScanVerdict> {
  const rosterMeta = await getRosterMeta();
  if (rosterMeta === null) return unableToVerify('no_roster', 'offline');
  // An unparseable valid_until is NaN, which fails this check: treated as expired (fail safe).
  const isRosterStillValid = Date.parse(rosterMeta.validUntil) > now().getTime();
  if (!isRosterStillValid) return unableToVerify('roster_expired', 'offline');
  const rosterEntry = await findByHash(await sha256Hex(qrId));
  if (rosterEntry === null) return unableToVerify('unknown_tag', 'offline');
  return verdictFromRiderDetails(rosterEntry, 'offline', rosterMeta.syncedAt);
}

async function verifyTag(
  qrId: string,
  options: Pick<VerifyScanOptions, 'apiClient' | 'credentials' | 'signal'>,
  now: () => Date,
): Promise<ScanVerdict> {
  try {
    const tagLookupResult = await options.apiClient.lookupTag(
      { qrId },
      options.credentials,
      options.signal,
    );
    return verdictFromRiderDetails(tagLookupResult, 'online');
  } catch (lookupError) {
    if (lookupError instanceof TagNotFoundError) return invalidQr('tag_not_found');
    if (lookupError instanceof ClubInactiveError) return unableToVerify('club_inactive', 'online');
    if (lookupError instanceof NetworkError || lookupError instanceof ContractError) {
      logger.info('scan.lookup_failed_using_offline_roster', { error: lookupError });
      return verifyWithOfflineRoster(qrId, now);
    }
    throw lookupError;
  }
}

/**
 * Verifies one scanned payload and stores its history snapshot. Rejects with DeviceRevokedError
 * (caller wipes), RequestCancelledError, StaleScanSessionError or storage errors; nothing is written
 * in any of those cases.
 */
export async function verifyScan(options: VerifyScanOptions): Promise<VerifiedScan> {
  const now = options.now ?? (() => new Date());
  const scannedAtDate = now();
  const qrId = normalizeQrPayload(options.rawPayload);

  let scanResult: ScanResult;
  const scanVerdict =
    qrId === null ? invalidQr('not_a_tmt_code') : await verifyTag(qrId, options, now);
  if (qrId === null || scanVerdict.status === 'invalid_qr') {
    // Arbitrary scanned text and unregistered tag IDs are never persisted or looked up in history.
    scanResult = {
      ...scanVerdict,
      qrId: INVALID_QR_HISTORY_QR_ID,
      scannedAt: scannedAtDate.toISOString(),
    };
  } else {
    // Read before this scan's own row is inserted, so it reports the earlier scan.
    const previousScanToday = await findLatestTodayByQrId(qrId, scannedAtDate);
    scanResult = {
      ...scanVerdict,
      qrId,
      scannedAt: scannedAtDate.toISOString(),
      ...(previousScanToday === null ? {} : { previouslyScannedAt: previousScanToday.scannedAt }),
    };
  }

  if (!options.isSessionCurrent()) throw new StaleScanSessionError();
  const historyId = Crypto.randomUUID();
  await insertScanSnapshot({ ...scanResult, id: historyId });
  logger.info('scan.verified', {
    status: scanResult.status,
    reason: scanResult.reason,
    source: scanResult.source,
  });
  return { historyId, scanResult };
}
