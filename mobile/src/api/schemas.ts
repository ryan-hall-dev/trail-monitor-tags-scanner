// Wire format of dad's API (docs/plans/scanner-app-discovery.md, contract of 2026-12-15) and the
// mapping from snake_case wire JSON to the app's camelCase types. Every response is parsed here;
// a mismatch becomes a ContractError in the client.
import { z } from 'zod';

import type { EmergencyContact, RosterEntry } from '../domain/types';
import { logger } from '../logging/logger';
import type {
  ActivateDeviceRequest,
  DeviceActivation,
  RosterDownload,
  TagLookupRequest,
  TagLookupResult,
} from './ApiClient';
import type { ParsedApiErrorBody } from './errors';

export const API_PATHS = {
  activate: '/api/v1/scanner/activate',
  lookup: '/api/v1/tags/lookup',
  roster: '/api/v1/scanner/roster',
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

// ---- Responses ----

const nonEmptyTextSchema = z.string().trim().min(1);
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

export const activateResponseSchema = z
  .object({
    scanner_uuid: nonEmptyTextSchema,
    authentication_token: nonEmptyTextSchema,
  })
  .transform((wire): DeviceActivation => ({
    scannerUuid: wire.scanner_uuid,
    authenticationToken: wire.authentication_token,
  }));

// ASSUMED: ICE fields may be null or missing when a rider has no emergency contact. The contact is
// only exposed when both name and phone are present, because the ICE screen needs both.
const optionalIceTextSchema = z
  .string()
  .nullish()
  .transform((text) => (text === null || text === undefined ? '' : text.trim()));

function toEmergencyContact(iceName: string, icePhone: string): EmergencyContact | undefined {
  if (iceName === '' || icePhone === '') return undefined;
  return { name: iceName, phone: icePhone };
}

const riderWireFields = {
  // Kept as free text: unrecognised statuses (e.g. 'cancelled') must reach the scan layer, which
  // maps them to Unable to verify instead of failing the whole response.
  tag_status: nonEmptyTextSchema,
  rider_name: nonEmptyTextSchema,
  club_name: nonEmptyTextSchema,
  ice_name: optionalIceTextSchema,
  ice_phone: optionalIceTextSchema,
};

export const lookupResponseSchema = z.object(riderWireFields).transform((wire): TagLookupResult => {
  const emergencyContact = toEmergencyContact(wire.ice_name, wire.ice_phone);
  return {
    tagStatus: wire.tag_status,
    riderName: wire.rider_name,
    clubName: wire.club_name,
    ...(emergencyContact === undefined ? {} : { emergencyContact }),
  };
});

// ASSUMED: the roster JSON shape is a guess from the contract prose ("SHA-256 hashes of QR IDs,
// rider + ICE details, statuses, valid_until"). Confirm in task 6.1.
const rosterRiderSchema = z
  .object({
    qr_id_hash: z.string().regex(SHA256_HEX_PATTERN),
    ...riderWireFields,
  })
  .transform((rider): RosterEntry => {
    const emergencyContact = toEmergencyContact(rider.ice_name, rider.ice_phone);
    return {
      qrIdHash: rider.qr_id_hash.toLowerCase(),
      riderName: rider.rider_name,
      clubName: rider.club_name,
      tagStatus: rider.tag_status,
      ...(emergencyContact === undefined ? {} : { emergencyContact }),
    };
  });

// The envelope is strict: a broken valid_until or riders list fails the whole download
// (ContractError), so the stored roster is kept. Rider rows are validated one by one: a bad row (null
// or empty name/club/status, malformed hash, not an object) is dropped and the good rows are kept,
// so one bad record on the backend cannot block a whole club's offline roster. Only the dropped
// count is logged, never row values. If every row is bad, the row shape itself has changed (e.g. a
// renamed field): that fails as a ContractError instead of replacing the roster with an empty one.
//
// ASSUMED: valid_until is ISO 8601 with an offset or Z (e.g. "2026-12-20T00:00:00Z"). A Laravel
// default "YYYY-MM-DD HH:mm:ss" (no zone) is rejected on purpose rather than guessed as UTC or local
// time: a wrong guess would keep an expired roster in use. Confirm the format in task 6.1.
export const rosterResponseSchema = z
  .object({
    valid_until: z.iso.datetime({ offset: true }),
    riders: z.array(z.unknown()),
  })
  .transform((wire, context): RosterDownload => {
    const entries: RosterEntry[] = [];
    for (const wireRider of wire.riders) {
      const parsedRider = rosterRiderSchema.safeParse(wireRider);
      if (parsedRider.success) entries.push(parsedRider.data);
    }
    const droppedRiderCount = wire.riders.length - entries.length;
    if (droppedRiderCount > 0 && entries.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['riders'],
        message: 'Every rider row failed validation.',
      });
      return z.NEVER;
    }
    if (droppedRiderCount > 0) {
      logger.warn('api.roster_invalid_rows_dropped', { droppedRiderCount });
    }
    return { validUntil: wire.valid_until, entries };
  });

// The envelope accepts unknown rows (validated per row), so the rider type comes from the row schema.
export type RosterResponseWireBody = Omit<z.input<typeof rosterResponseSchema>, 'riders'> & {
  riders: z.input<typeof rosterRiderSchema>[];
};
export type LookupResponseWireBody = z.input<typeof lookupResponseSchema>;
export type ActivateResponseWireBody = z.input<typeof activateResponseSchema>;

// ASSUMED: Laravel-style error body ({ message, error | code }). Anything else is ignored.
const errorResponseSchema = z
  .looseObject({
    message: z.string().optional(),
    error: z.string().optional(),
    code: z.string().optional(),
  })
  .transform((wire): ParsedApiErrorBody => ({
    message: wire.message,
    errorCode: wire.code ?? wire.error,
  }));

export function parseApiErrorBody(body: unknown): ParsedApiErrorBody | undefined {
  const parsedErrorBody = errorResponseSchema.safeParse(body);
  return parsedErrorBody.success ? parsedErrorBody.data : undefined;
}
