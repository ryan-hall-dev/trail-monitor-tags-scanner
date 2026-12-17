// Shared domain types (plan: docs/plans/scanner-app-v1.md, "Domain types").

export type ScanStatus = 'valid' | 'expired' | 'revoked' | 'unable_to_verify' | 'invalid_qr';

export type UnableToVerifyReason =
  | 'unknown_tag'
  | 'roster_expired'
  | 'no_roster'
  | 'connection_failed'
  | 'unrecognised_status'
  | 'club_inactive';

export type VerificationSource = 'online' | 'offline';

export interface EmergencyContact {
  name: string;
  phone: string;
}

export interface ScanResult {
  status: ScanStatus;
  reason?: UnableToVerifyReason;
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
  emergencyContact?: EmergencyContact;
  membershipValidUntil?: string;
}

export interface HistoryEntry extends Omit<ScanResult, 'qrId'> {
  id: string;
  qrId: string;
}
