// Pins the app to the backend's REAL wire contract. The literal JSON below mirrors what the
// platform's source returns (verified from source 2026-12-18; not yet confirmed live, plan task 5.2). All names, numbers and tokens are synthetic.
import { createHash } from 'node:crypto';

import {
  ActivationCodeRejectedError,
  ActivationRateLimitedError,
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  TagConflictError,
  TagNotFoundError,
} from '../../src/api/errors';
import { HttpApiClient } from '../../src/api/HttpApiClient';
import {
  activateResponseSchema,
  lookupResponseSchema,
  rosterResponseSchema,
} from '../../src/api/schemas';
import { sha256Hex } from '../../src/scan/hash';

const QR_TEXT = 'ABCDEF0123456789'.repeat(4);
// Built at runtime so the secret scanner does not mistake a fake 64-hex literal for a real one.
const SYNTHETIC_TOKEN = Array.from({ length: 64 }, (_, index) => (index % 16).toString(16)).join(
  '',
);

// ---- Literal success bodies, as the backend sends them ----

const ACTIVATE_201_BODY = `{
  "data": {
    "scanner_uuid": "9d3f0c2e-6a41-4b7e-8c55-1f2a3b4c5d6e",
    "authentication_token": "${SYNTHETIC_TOKEN}",
    "token_type": "Bearer",
    "club_cluster": { "id": 1, "name": "Sample Cluster" },
    "clubs": [{ "id": 2, "name": "Sample Valley Riders" }]
  }
}`;

const LOOKUP_200_BODY = `{
  "data": {
    "tag_status": "valid",
    "rider_name": "Sample Rider",
    "club_name": "Sample Valley Riders",
    "ice_name": "Sample Contact",
    "ice_phone": "+44 7700 900000",
    "result": "valid",
    "reason": null
  }
}`;

const ROSTER_200_BODY = `{
  "data": [
    {
      "qr_id_hash": "${createHash('sha256').update(QR_TEXT.toLowerCase()).digest('hex')}",
      "tag_status": "valid",
      "rider_name": "Sample Rider",
      "club_name": "Sample Valley Riders",
      "ice_name": "Sample Contact",
      "ice_phone": "+44 7700 900000",
      "result": "valid",
      "reason": null,
      "valid_from": "2026-01-01",
      "valid_until": "2026-12-31"
    },
    {
      "qr_id_hash": "${'1a'.repeat(32)}",
      "tag_status": "revoked",
      "rider_name": "Revoked Rider",
      "club_name": "Sample Valley Riders",
      "ice_name": "Another Contact",
      "ice_phone": "+44 7700 900001",
      "result": "invalid",
      "reason": "tag_revoked",
      "valid_from": "2026-01-01",
      "valid_until": "2026-12-31"
    },
    {
      "qr_id_hash": "${'2b'.repeat(32)}",
      "tag_status": "expired",
      "rider_name": "Future Rider",
      "club_name": "Sample Valley Riders",
      "ice_name": "Third Contact",
      "ice_phone": "+44 7700 900002",
      "result": "invalid",
      "reason": "not_yet_valid",
      "valid_from": "2027-03-01",
      "valid_until": "2027-12-31"
    }
  ],
  "meta": {
    "club_cluster": { "id": 1, "name": "Sample Cluster" },
    "clubs": [{ "id": 2, "name": "Sample Valley Riders" }],
    "generated_at": "2026-12-17T10:00:00+00:00",
    "valid_until": "2026-12-18T10:00:00+00:00",
    "count": 3
  }
}`;

// ---- Literal error bodies ----

const ACTIVATE_422_BODY = `{
  "message": "This activation code is invalid, expired, or already used.",
  "errors": { "activation_code": ["This activation code is invalid, expired, or already used."] }
}`;
const THROTTLE_429_BODY = '{"message": "Too Many Attempts."}';
const AUTH_REQUIRED_401_BODY = '{"message": "Scanner authentication required."}';
const NOT_AUTHORIZED_401_BODY = '{"message": "Scanner is not authorized."}';
const CLUB_INACTIVE_403_BODY = '{"message": "This cluster has no active clubs."}';
const TAG_NOT_FOUND_404_BODY = '{"message": "Tag not found."}';
// reportTag bodies: from dad's message 2026-12-21, NOT exercised live (ASSUMED).
const REPORT_TAG_200_BODY = `{
  "data": {
    "status": "reported",
    "inventory_number": "TM-00000001",
    "reason": "tag_damaged",
    "tag_status": "revoked",
    "rider_status": "tag_damaged"
  }
}`;
const REPORT_TAG_ALREADY_REPORTED_200_BODY = REPORT_TAG_200_BODY.replace(
  '"reported"',
  '"already_reported"',
);
const REPORT_TAG_404_BODY = '{"message": "Tag not found.", "reason": "tag_not_found"}';
const REPORT_TAG_409_BODY = '{"message": "Tag already replaced."}';
const REPORT_TAG_422_BODY = `{
  "message": "The inventory number field format is invalid.",
  "errors": { "inventory_number": ["The inventory number field format is invalid."] }
}`;
const DEVICE_REVOKED_401_BODY =
  '{"message": "Scanner is not authorized.", "reason": "device_revoked"}';

const LOOKUP_422_BODY = `{
  "message": "The qr id field format is invalid.",
  "errors": { "qr_id": ["The qr id field format is invalid."] }
}`;

describe('success bodies parse with the real schemas', () => {
  it('activate 201 (wrapped in data, token_type and clubs ignored, cluster name kept)', () => {
    expect(activateResponseSchema.parse(JSON.parse(ACTIVATE_201_BODY))).toEqual({
      scannerUuid: '9d3f0c2e-6a41-4b7e-8c55-1f2a3b4c5d6e',
      authenticationToken: SYNTHETIC_TOKEN,
      clubName: 'Sample Cluster',
    });
  });

  it('lookup 200 (wrapped in data, no membership expiry)', () => {
    expect(lookupResponseSchema.parse(JSON.parse(LOOKUP_200_BODY))).toEqual({
      tagStatus: 'valid',
      riderName: 'Sample Rider',
      clubName: 'Sample Valley Riders',
      emergencyContact: { name: 'Sample Contact', phone: '+44 7700 900000' },
    });
  });

  it.each(['valid', 'revoked', 'expired'])('lookup keeps tag_status %s as sent', (tagStatus) => {
    const body = JSON.parse(LOOKUP_200_BODY) as { data: Record<string, unknown> };
    body.data.tag_status = tagStatus;

    expect(lookupResponseSchema.parse(body).tagStatus).toBe(tagStatus);
  });

  it('roster 200: meta.valid_until is the roster expiry, per-row dates are ignored', () => {
    const rosterDownload = rosterResponseSchema.parse(JSON.parse(ROSTER_200_BODY));

    expect(rosterDownload.validUntil).toBe('2026-12-18T10:00:00+00:00');
    expect(rosterDownload.clubName).toBe('Sample Cluster');
    expect(rosterDownload.entries.map((entry) => entry.reason)).toEqual([
      undefined,
      'tag_revoked',
      'not_yet_valid',
    ]);
    expect(rosterDownload.entries.map((entry) => entry.tagStatus)).toEqual([
      'valid',
      'revoked',
      'expired',
    ]);
    expect(Object.keys(rosterDownload.entries[1]).sort()).toEqual([
      'clubName',
      'emergencyContact',
      'qrIdHash',
      'reason',
      'riderName',
      'tagStatus',
    ]);
  });

  it('roster qr_id_hash is sha256 of the lowercase 64-hex text (not hex-decoded)', async () => {
    const rosterDownload = rosterResponseSchema.parse(JSON.parse(ROSTER_200_BODY));

    expect(rosterDownload.entries[0].qrIdHash).toBe(await sha256Hex(QR_TEXT.toLowerCase()));
  });
});

describe('every error status and body maps to one outcome (through HttpApiClient)', () => {
  const credentials = { authenticationToken: SYNTHETIC_TOKEN };
  const activate = (client: HttpApiClient) =>
    client.activateDevice({
      activationCode: 'A'.repeat(32),
      deviceName: 'iPhone',
      platform: 'ios',
    });
  const lookup = (client: HttpApiClient) =>
    client.lookupTag({ qrId: QR_TEXT.toLowerCase() }, credentials);
  const roster = (client: HttpApiClient) => client.downloadRoster(credentials);
  const reportTag = (client: HttpApiClient) =>
    client.reportTag({ inventoryNumber: 'TM-00000001', reason: 'damaged' }, credentials);

  function clientAnswering(httpStatus: number, body: string): HttpApiClient {
    return new HttpApiClient({
      apiBaseUrl: 'https://tags.example.test',
      fetchImplementation: (async () =>
        new Response(body, {
          status: httpStatus,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
    });
  }

  it.each([
    [
      'activate 422 (any bad code: one identical body)',
      activate,
      422,
      ACTIVATE_422_BODY,
      ActivationCodeRejectedError,
    ],
    ['activate 429 (throttle)', activate, 429, THROTTLE_429_BODY, ActivationRateLimitedError],
    ['activate 404 (wrong URL)', activate, 404, '{"message": "Not Found"}', ContractError],
    ['activate 404 non-JSON (dead tunnel)', activate, 404, '<html>nope</html>', ContractError],
    ['lookup 401 authentication required', lookup, 401, AUTH_REQUIRED_401_BODY, DeviceRevokedError],
    [
      'lookup 401 not authorized (revoked device)',
      lookup,
      401,
      NOT_AUTHORIZED_401_BODY,
      DeviceRevokedError,
    ],
    ['lookup 403 club inactive', lookup, 403, CLUB_INACTIVE_403_BODY, ClubInactiveError],
    [
      'lookup 404 tag not found (unknown or other club)',
      lookup,
      404,
      TAG_NOT_FOUND_404_BODY,
      TagNotFoundError,
    ],
    ['lookup 422 malformed qr_id', lookup, 422, LOOKUP_422_BODY, ContractError],
    ['lookup 429 throttle', lookup, 429, THROTTLE_429_BODY, NetworkError],
    ['roster 401 authentication required', roster, 401, AUTH_REQUIRED_401_BODY, DeviceRevokedError],
    [
      'roster 401 not authorized (revoked device)',
      roster,
      401,
      NOT_AUTHORIZED_401_BODY,
      DeviceRevokedError,
    ],
    ['roster 403 club inactive', roster, 403, CLUB_INACTIVE_403_BODY, ClubInactiveError],
    ['roster 429 throttle', roster, 429, THROTTLE_429_BODY, NetworkError],
    // 409 is a conflict on reportTag only.
    ['lookup 409 stays unexpected', lookup, 409, REPORT_TAG_409_BODY, ContractError],
    ['roster 409 stays unexpected', roster, 409, REPORT_TAG_409_BODY, ContractError],
    ['reportTag 401 revoked device', reportTag, 401, DEVICE_REVOKED_401_BODY, DeviceRevokedError],
    ['reportTag 403 club inactive', reportTag, 403, CLUB_INACTIVE_403_BODY, ClubInactiveError],
    ['reportTag 404 tag not found', reportTag, 404, REPORT_TAG_404_BODY, TagNotFoundError],
    ['reportTag 409 conflict', reportTag, 409, REPORT_TAG_409_BODY, TagConflictError],
    ['reportTag 422 malformed', reportTag, 422, REPORT_TAG_422_BODY, ContractError],
    ['reportTag 429 throttle', reportTag, 429, THROTTLE_429_BODY, NetworkError],
    ['reportTag 500 server error', reportTag, 500, '', NetworkError],
  ] as const)('%s', async (_description, callEndpoint, httpStatus, body, expectedErrorClass) => {
    const error = await callEndpoint(clientAnswering(httpStatus, body)).catch(
      (caughtError: unknown) => caughtError,
    );

    expect(error).toBeInstanceOf(expectedErrorClass);
  });

  it('a revoked TAG is a 200 with tag_status revoked, never an error', async () => {
    const revokedBody = LOOKUP_200_BODY.replace('"valid"', '"revoked"');

    await expect(lookup(clientAnswering(200, revokedBody))).resolves.toMatchObject({
      tagStatus: 'revoked',
    });
  });

  it('parses the literal success bodies end to end', async () => {
    await expect(activate(clientAnswering(201, ACTIVATE_201_BODY))).resolves.toMatchObject({
      authenticationToken: SYNTHETIC_TOKEN,
    });
    await expect(lookup(clientAnswering(200, LOOKUP_200_BODY))).resolves.toMatchObject({
      riderName: 'Sample Rider',
    });
    await expect(roster(clientAnswering(200, ROSTER_200_BODY))).resolves.toMatchObject({
      validUntil: '2026-12-18T10:00:00+00:00',
    });
    await expect(reportTag(clientAnswering(200, REPORT_TAG_200_BODY))).resolves.toEqual({
      status: 'reported',
    });
    await expect(
      reportTag(clientAnswering(200, REPORT_TAG_ALREADY_REPORTED_200_BODY)),
    ).resolves.toEqual({ status: 'already_reported' });
  });
});
