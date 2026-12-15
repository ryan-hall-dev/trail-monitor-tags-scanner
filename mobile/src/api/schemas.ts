// Wire format of dad's API (docs/plans/scanner-app-discovery.md, contract of 2026-12-15) and the
// mapping from snake_case wire JSON to the app's camelCase types. Every response is parsed here;
// a mismatch becomes a ContractError in the client.
import { z } from 'zod';

import type { EmergencyContact } from '../domain/types';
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
export const rosterResponseSchema = z
  .object({
    valid_until: z.iso.datetime({ offset: true }),
    riders: z.array(
      z.object({
        qr_id_hash: z.string().regex(SHA256_HEX_PATTERN),
        ...riderWireFields,
      }),
    ),
  })
  .transform((wire): RosterDownload => ({
    validUntil: wire.valid_until,
    entries: wire.riders.map((rider) => {
      const emergencyContact = toEmergencyContact(rider.ice_name, rider.ice_phone);
      return {
        qrIdHash: rider.qr_id_hash.toLowerCase(),
        riderName: rider.rider_name,
        clubName: rider.club_name,
        tagStatus: rider.tag_status,
        ...(emergencyContact === undefined ? {} : { emergencyContact }),
      };
    }),
  }));

export type RosterResponseWireBody = z.input<typeof rosterResponseSchema>;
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
