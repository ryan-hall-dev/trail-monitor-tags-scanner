// Wire format of dad's API (docs/plans/scanner-app-discovery.md; verified from the backend source
// on 2026-12-18; success shapes last confirmed live 2026-12-17, before the club cluster change) and the
// mapping from snake_case wire JSON to the app's camelCase types. Every response is parsed here;
// a mismatch becomes a ContractError in the client.
import { z } from 'zod';

import type { EmergencyContact, RosterEntry } from '../domain/types';
import { logger } from '../logging/logger';
import type {
  ActivateDeviceRequest,
  DeviceActivation,
  ReportTagRequest,
  ReportTagResult,
  RosterDownload,
  TagLookupRequest,
  TagLookupResult,
} from './ApiClient';

export const API_PATHS = {
  activate: '/api/v1/scanner/activate',
  lookup: '/api/v1/tags/lookup',
  roster: '/api/v1/scanner/roster',
  // From dad's message 2026-12-21 (docs/feedback/2026-12-21-dad-damaged-tag-reporting.md); the
  // backend is built but not exercised live.
  reportTag: '/api/v1/tags/report-damage',
} as const;

// ---- Requests: exactly the contract fields, nothing else (never rider data, GPS or scans). ----

export interface ActivateRequestWireBody {
  activation_code: string;
  device_name: string;
  platform: 'ios' | 'android';
}

export interface LookupRequestWireBody {
  qr_id: string;
}

export interface ReportTagRequestWireBody {
  inventory_number: string;
  reason: 'damaged' | 'lost' | 'stolen';
}

export function buildActivateRequestWireBody(
  request: ActivateDeviceRequest,
): ActivateRequestWireBody {
  return {
    activation_code: request.activationCode,
    device_name: request.deviceName,
    platform: request.platform,
  };
}

export function buildLookupRequestWireBody(request: TagLookupRequest): LookupRequestWireBody {
  return { qr_id: request.qrId };
}

// Exactly inventory_number and reason: no rider data, GPS or scan records. Never 'missing'.
export function buildReportTagRequestWireBody(request: ReportTagRequest): ReportTagRequestWireBody {
  return { inventory_number: request.inventoryNumber, reason: request.reason };
}

// ---- Responses ----

const nonEmptyTextSchema = z.string().trim().min(1);
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

// 201 { data: { scanner_uuid, authentication_token, token_type: "Bearer", club_cluster: {id, name},
// clubs: [...] } }. token_type and clubs are ignored. The activation code is already spent when this
// parses, so the cluster (display only) is tolerated missing, null or malformed instead of failing
// the activation. The cluster name goes into `clubName` (the field name predates clusters).
const activationClusterSchema = z
  .object({ name: z.string().trim().min(1) })
  .nullish()
  .catch(undefined);

export const activateResponseSchema = z
  .object({
    data: z.object({
      scanner_uuid: nonEmptyTextSchema,
      authentication_token: nonEmptyTextSchema,
      club_cluster: activationClusterSchema,
    }),
  })
  .transform(({ data }): DeviceActivation => ({
    scannerUuid: data.scanner_uuid,
    authenticationToken: data.authentication_token,
    ...(data.club_cluster ? { clubName: data.club_cluster.name } : {}),
  }));

// The backend columns are NOT NULL (verified from source), but a null, missing or blank ICE field is
// still tolerated: the contact is only exposed when both name and phone are present, because the ICE
// screen needs both.
const optionalIceTextSchema = z
  .string()
  .nullish()
  .transform((text) => (text === null || text === undefined ? '' : text.trim()));

function toEmergencyContact(iceName: string, icePhone: string): EmergencyContact | undefined {
  if (iceName === '' || icePhone === '') return undefined;
  return { name: iceName, phone: icePhone };
}

const riderWireFields = {
  // Kept as free text: unrecognised statuses must reach the scan layer, which
  // maps them to Unable to verify instead of failing the whole response.
  tag_status: nonEmptyTextSchema,
  rider_name: nonEmptyTextSchema,
  club_name: nonEmptyTextSchema,
  // Free text, never validated against a list: an unknown or odd-typed reason must not drop a row
  // or fail a lookup (.catch turns a non-string into absent).
  // `result` (also sent by the backend) is not parsed; tag_status drives the screen.
  reason: z.string().nullish().catch(undefined),
  ice_name: optionalIceTextSchema,
  ice_phone: optionalIceTextSchema,
};

// 200 { data: { tag_status, rider_name, club_name, ice_name, ice_phone } }. No membership expiry.
const lookupRiderSchema = z.object(riderWireFields);
export const lookupResponseSchema = z
  .object({ data: lookupRiderSchema })
  .transform(({ data }): TagLookupResult => {
    const emergencyContact = toEmergencyContact(data.ice_name, data.ice_phone);
    return {
      tagStatus: data.tag_status,
      ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
      riderName: data.rider_name,
      clubName: data.club_name,
      ...(emergencyContact === undefined ? {} : { emergencyContact }),
    };
  });

// One roster row. valid_from / valid_until (YYYY-MM-DD) are the tag's own validity window: ignored
// on purpose (a not-yet-valid tag already reports tag_status "expired"; the roster's expiry is
// meta.valid_until).
// Confirmed on the live run (task 6.1, 2026-12-17): qr_id_hash = sha256 of the lowercase 64-hex QR
// text; the test tag's hash was found in the live roster.
const rosterRiderSchema = z
  .object({
    qr_id_hash: z.string().regex(SHA256_HEX_PATTERN),
    // Confirmed live 2026-12-21 (4 of 4 roster rows on the dev API): the printed number, e.g.
    // "TM-00000001". Tolerant like `reason`: absent, null or odd-typed becomes absent, never a
    // dropped row, so a roster without it still syncs.
    inventory_number: z.string().nullish().catch(undefined),
    ...riderWireFields,
  })
  .transform((rider): RosterEntry => {
    const emergencyContact = toEmergencyContact(rider.ice_name, rider.ice_phone);
    return {
      qrIdHash: rider.qr_id_hash.toLowerCase(),
      riderName: rider.rider_name,
      clubName: rider.club_name,
      tagStatus: rider.tag_status,
      ...(typeof rider.inventory_number === 'string'
        ? { inventoryNumber: rider.inventory_number }
        : {}),
      ...(typeof rider.reason === 'string' ? { reason: rider.reason } : {}),
      ...(emergencyContact === undefined ? {} : { emergencyContact }),
    };
  });

// The envelope is strict: a broken meta or data list fails the whole download (ContractError), so
// the stored roster is kept. Rider rows are validated one by one: a bad row (null or empty
// name/club/status, malformed hash, not an object) is dropped and the good rows are kept, so one bad
// record on the backend cannot block a whole club's offline roster. Only the dropped count is logged,
// never row values. If every row is bad, the row shape itself has changed (e.g. a renamed field):
// that fails as a ContractError instead of replacing the roster with an empty one.
//
// meta.valid_until is ISO 8601 with an offset (e.g. "2026-12-18T10:00:00+00:00", now + 24 h). A
// value without a zone is rejected on purpose rather than guessed as UTC or local time: a wrong
// guess would keep an expired roster in use. meta.club_cluster.name is required (the app has no other
// source for the header name; the old meta.club_name is not accepted). meta.clubs, generated_at and
// count are ignored.
export const rosterResponseSchema = z
  .object({
    data: z.array(z.unknown()),
    meta: z.object({
      club_cluster: z.object({ name: nonEmptyTextSchema }),
      valid_until: z.iso.datetime({ offset: true }),
    }),
  })
  .transform((wire, context): RosterDownload => {
    const entries: RosterEntry[] = [];
    for (const wireRider of wire.data) {
      const parsedRider = rosterRiderSchema.safeParse(wireRider);
      if (parsedRider.success) entries.push(parsedRider.data);
    }
    const droppedRiderCount = wire.data.length - entries.length;
    if (droppedRiderCount > 0 && entries.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['data'],
        message: 'Every rider row failed validation.',
      });
      return z.NEVER;
    }
    if (droppedRiderCount > 0) {
      logger.warn('api.roster_invalid_rows_dropped', { droppedRiderCount });
    }
    return { validUntil: wire.meta.valid_until, clubName: wire.meta.club_cluster.name, entries };
  });

// 200 { data: { status: "reported" | "already_reported", inventory_number, reason, tag_status:
// "revoked", rider_status } } (confirmed live 2026-12-21 on the dev API; error statuses 401/403/409
// not exercised). Only `status` is read. It is open text on purpose: any value other than the two
// known successes fails the schema (ContractError), so the app never shows "blocked" for a status it
// does not understand.
const REPORT_TAG_SUCCESS_STATUSES = ['reported', 'already_reported'] as const;
export const reportTagResponseSchema = z
  .object({ data: z.object({ status: z.string() }) })
  .transform(({ data }, context): ReportTagResult => {
    const knownStatus = REPORT_TAG_SUCCESS_STATUSES.find((status) => status === data.status);
    if (knownStatus === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['data', 'status'],
        message: 'Unknown report status.',
      });
      return z.NEVER;
    }
    return { status: knownStatus };
  });

// The envelope accepts unknown rows (validated per row), so the rider type comes from the row schema.
export type RosterResponseWireBody = Omit<z.input<typeof rosterResponseSchema>, 'data'> & {
  data: z.input<typeof rosterRiderSchema>[];
};
export type LookupRiderWireBody = z.input<typeof lookupRiderSchema>;
export type LookupResponseWireBody = z.input<typeof lookupResponseSchema>;
export type ReportTagResponseWireBody = z.input<typeof reportTagResponseSchema>;
export type ActivateResponseWireBody = z.input<typeof activateResponseSchema>;
