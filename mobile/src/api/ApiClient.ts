// The app's only view of dad's backend (ADR 0002). Two implementations: HttpApiClient (real) and
// FakeApiClient (demo mode), chosen in createApiClient. Every method rejects with the typed errors
// in ./errors; an AbortSignal from the caller cancels with RequestCancelledError.
import type { EmergencyContact, RosterEntry } from '../domain/types';

export type DevicePlatform = 'ios' | 'android';

export interface ActivateDeviceRequest {
  activationCode: string;
  deviceName: string;
  platform: DevicePlatform;
}

export interface DeviceActivation {
  scannerUuid: string;
  authenticationToken: string;
  // Holds the club cluster name now (the field name predates clusters). Shown on the "Device
  // activated" screen before the first roster download.
  clubName?: string;
}

export interface TagLookupRequest {
  // The scanned 64-hex QR text, already validated and lowercased by the scan layer.
  qrId: string;
}

// Only what authenticated calls need. The contract sends no scanner-UUID header, so a stored
// credentials object with more fields can be passed as-is.
export interface ApiCredentials {
  authenticationToken: string;
}

export interface TagLookupResult {
  // Raw backend status. 'valid' | 'expired' | 'revoked' are known; anything else (e.g.
  // 'cancelled') is kept so the scan layer can map it to Unable to verify.
  tagStatus: string;
  // Free text from the backend (e.g. 'rider_inactive'); the scan layer matches it against known reasons.
  reason?: string;
  riderName: string;
  clubName: string;
  emergencyContact?: EmergencyContact;
}

export interface RosterDownload {
  // ISO 8601 instant (meta.valid_until, with offset) after which the roster and its personal data must not be used.
  validUntil: string;
  // The club cluster name (meta.club_cluster.name); the field name predates clusters.
  clubName: string;
  entries: RosterEntry[];
}

// 'missing' exists on the backend (stored as 'lost') but the app never sends it.
export type ReportTagReason = 'damaged' | 'lost' | 'stolen';

export interface ReportTagRequest {
  // The printed inventory number (TM-...). Identifies the tag; never logged.
  inventoryNumber: string;
  reason: ReportTagReason;
}

// Only 'reported' and 'already_reported' (a safe repeat) are successes; any other backend status is a
// ContractError, so a result never claims the tag is blocked when the backend did not say so.
export interface ReportTagResult {
  status: 'reported' | 'already_reported';
}

export interface ApiClient {
  activateDevice(request: ActivateDeviceRequest, signal?: AbortSignal): Promise<DeviceActivation>;
  lookupTag(
    request: TagLookupRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<TagLookupResult>;
  downloadRoster(credentials: ApiCredentials, signal?: AbortSignal): Promise<RosterDownload>;
  // Revokes the tag on the backend. Online only; never retried by the client (a repeat is safe, so
  // the caller retries by user action).
  reportTag(
    request: ReportTagRequest,
    credentials: ApiCredentials,
    signal?: AbortSignal,
  ): Promise<ReportTagResult>;
}
