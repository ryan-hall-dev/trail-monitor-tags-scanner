// Shared domain types (plan: docs/plans/scanner-app-v1.md, "Domain types").

export type ScanStatus = 'valid' | 'expired' | 'revoked' | 'unable_to_verify' | 'invalid_qr';

export type UnableToVerifyReason =
  | 'unknown_tag'
  | 'roster_expired'
  | 'no_roster'
  | 'connection_failed'
  | 'unrecognised_status'
  | 'club_inactive';

// Why the platform reported a tag as expired or revoked (lookup and roster `reason`). Optional and
// open on the wire: an unknown reason string never changes the screen, which follows tag_status.
export type TagReason =
  | 'expired'
  | 'not_yet_valid'
  | 'rider_inactive'
  | 'rider_cancelled'
  | 'tag_revoked'
  | 'tag_damaged';

export type InvalidQrCause = 'not_a_tmt_code' | 'tag_not_found';

export type VerificationSource = 'online' | 'offline';

export interface EmergencyContact {
  name: string;
  phone: string;
}

export interface ScanResult {
  status: ScanStatus;
  reason?: UnableToVerifyReason;
  tagReason?: TagReason;
  // Only on invalid_qr; tells a malformed QR from an online 404. Not stored in history.
  invalidQrCause?: InvalidQrCause;
  source?: VerificationSource;
  qrId: string;
  riderName?: string;
  clubName?: string;
  emergencyContact?: EmergencyContact;
  membershipValidUntil?: string;
  rosterSyncedAt?: string;
  previouslyScannedAt?: string;
  scannedAt: string;
}

export interface RosterEntry {
  qrIdHash: string;
  riderName: string;
  clubName: string;
  tagStatus: string;
  /** The number printed on the tag (e.g. TM-00000001); absent when the backend did not send it. */
  inventoryNumber?: string;
  reason?: string;
  emergencyContact?: EmergencyContact;
  membershipValidUntil?: string;
}

export interface HistoryEntry extends Omit<ScanResult, 'qrId'> {
  id: string;
  qrId: string;
}
