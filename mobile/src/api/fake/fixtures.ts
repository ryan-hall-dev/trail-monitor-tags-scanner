// DEMO ONLY (plan Q31). Synthetic riders for the fake API, the debug scan deep link and the printable
// test-QR sheet (scripts/generate-test-qr-sheet.ts). Never import this from production code paths:
// it is reachable only through the demo-gated require in createApiClient.
//
// The sentinel and the distinctive rider name below are what scripts/check-no-demo-in-prod.sh
// greps for in the production bundle. Keep them unique and keep them in this file.
//
// Phone numbers use Ofcom's 07700 900xxx range, reserved for fiction.
import type { LookupRiderWireBody } from '../schemas';

export const DEMO_FIXTURE_SENTINEL = 'TMT_DEMO_FIXTURE_SENTINEL';
export const DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME = 'Zebedee Quillfeather';

// The scanner's club cluster (what the header and Settings show) and the rider's own club, which
// results show. The demo cluster holds the demo club only; the other club's tags are invisible to it.
export const DEMO_CLUB_CLUSTER_NAME = 'Demo Valley Cluster';
export const DEMO_CLUB_NAME = 'Demo Valley Riders';
export const DEMO_OTHER_CLUB_NAME = 'Other Ridge Riders';
// A second club inside the demo cluster, so the roster holds similar rider names in different clubs.
export const DEMO_SECOND_CLUB_IN_CLUSTER_NAME = 'Pinewood Pedallers';

// Documented demo activation codes (not real codes; real ones only ever come from env).
export const DEMO_ACCEPTED_ACTIVATION_CODE = 'DEMO-ACTIVATE';
export const DEMO_SCANNER_UUID = '0d3e0000-0000-4000-8000-000000000001';

// A tag that exists in no club (lookup 404, not in the roster) and a payload that is not a tag.
export const DEMO_UNREGISTERED_QR_TEXT = '0123456789abcdef'.repeat(4);
export const DEMO_INVALID_QR_TEXT = 'https://example.com/not-a-trail-monitor-tag';

// Printed inventory numbers (TM-...) with a scripted report-tag outcome, shared by Jest and Maestro.
// Any other TM- number reports successfully (then already_reported on a repeat).
export const DEMO_REPORT_INVENTORY_NUMBER_REPORTED = 'TM-00000001';
export const DEMO_REPORT_INVENTORY_NUMBER_NOT_FOUND = 'TM-00000404';
export const DEMO_REPORT_INVENTORY_NUMBER_CONFLICT = 'TM-00000409';
export const DEMO_REPORT_INVENTORY_NUMBER_MALFORMED = 'TM-00000422';
export const DEMO_REPORT_INVENTORY_NUMBER_SERVER_ERROR = 'TM-00000503';

export type DemoTagFixtureId =
  | 'valid_with_emergency_contact'
  | 'valid_without_emergency_contact'
  | 'expired'
  | 'not_yet_valid'
  | 'rider_inactive'
  | 'rider_cancelled'
  | 'revoked'
  | 'tag_damaged'
  | 'unrecognised_status_cancelled'
  | 'similar_name_first_club'
  | 'similar_name_second_club'
  | 'other_club';

export interface DemoTagFixture {
  fixtureId: DemoTagFixtureId;
  // The exact text printed in the QR: 64 lowercase hex characters.
  qrText: string;
  // SHA-256 hex of the lowercase qrText itself (NOT hex-decoded), as the roster sends it.
  // Precomputed with scripts/compute-fixture-qr-hashes.ts and re-checked by a test.
  qrIdHash: string;
  // Tags of other clubs are invisible to this device: lookup 404, excluded from the roster.
  isInDemoClub: boolean;
  // The tag's own validity window as the roster sends it (YYYY-MM-DD). The app ignores both dates.
  tagValidFrom: string;
  tagValidUntil: string;
  // The fields lookup and the roster rows share (inside `data` for lookup).
  // inventory_number is sent by the roster only (lookup ignores it). Unique per fixture, none of the
  // scripted report numbers above (404, 409, 422, 503).
  wireRider: LookupRiderWireBody & { inventory_number: string };
}

export const DEMO_TAG_FIXTURES: readonly DemoTagFixture[] = [
  {
    fixtureId: 'valid_with_emergency_contact',
    qrText: '0a11ce00'.repeat(8),
    qrIdHash: '5ce5276473fba5ee2d1e78f28237e9c45b83f19057d85644a235e0fc676739a5',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000001',
      tag_status: 'valid',
      reason: null,
      rider_name: DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Marigold Quillfeather',
      ice_phone: '+44 7700 900123',
    },
  },
  {
    fixtureId: 'valid_without_emergency_contact',
    qrText: '0b0b0b0b'.repeat(8),
    qrIdHash: '1290ff1f79b9e8645c2d7e9c9e750826b680180f8a0d812b6474707f19498cc7',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000002',
      tag_status: 'valid',
      reason: null,
      rider_name: 'Ottoline Brackenridge',
      club_name: DEMO_CLUB_NAME,
      ice_name: null,
      ice_phone: null,
    },
  },
  {
    fixtureId: 'expired',
    qrText: '0e0e0e0e'.repeat(8),
    qrIdHash: '4db04ce6848ee9470b75208f45bde6391bc522cae22cd73adb41859bc0dc40c7',
    isInDemoClub: true,
    tagValidFrom: '2025-01-01',
    tagValidUntil: '2025-12-31',
    wireRider: {
      inventory_number: 'TM-00000003',
      tag_status: 'expired',
      reason: 'expired',
      rider_name: 'Barnaby Fernsworth',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Hettie Fernsworth',
      ice_phone: '+44 7700 900456',
    },
  },
  {
    fixtureId: 'revoked',
    qrText: '0d0d0d0d'.repeat(8),
    qrIdHash: 'e6d52a976e79bfba158b482530b6cbd9bdf9738c67eeac4deec90b436c4811cb',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000004',
      tag_status: 'revoked',
      reason: 'tag_revoked',
      rider_name: 'Imogen Stonecrop',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Rufus Stonecrop',
      ice_phone: '+44 7700 900789',
    },
  },
  {
    fixtureId: 'not_yet_valid',
    qrText: '1a1a1a1a'.repeat(8),
    qrIdHash: '3f118ed8127e1144f604493e2ee91c5f130288bf0cb71bd7caad7b5c4de78de8',
    isInDemoClub: true,
    tagValidFrom: '2027-06-01',
    tagValidUntil: '2028-05-31',
    wireRider: {
      inventory_number: 'TM-00000005',
      tag_status: 'expired',
      reason: 'not_yet_valid',
      rider_name: 'Lavinia Thistlewood',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Percival Thistlewood',
      ice_phone: '+44 7700 900111',
    },
  },
  {
    fixtureId: 'rider_inactive',
    qrText: '1b1b1b1b'.repeat(8),
    qrIdHash: '139abc26bd4947b987d9e864654898d05cb6700b38dfe75723577b5430be3205',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000006',
      tag_status: 'revoked',
      reason: 'rider_inactive',
      rider_name: 'Octavia Wrenfield',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Jasper Wrenfield',
      ice_phone: '+44 7700 900222',
    },
  },
  {
    fixtureId: 'rider_cancelled',
    qrText: '1c1c1c1c'.repeat(8),
    qrIdHash: '4ed4029b44afb5f339314d2cab0bea4a2f3e64b71d4039b61f864d9c5ca99034',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000007',
      tag_status: 'revoked',
      reason: 'rider_cancelled',
      rider_name: 'Ambrose Heatherley',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Clementine Heatherley',
      ice_phone: '+44 7700 900333',
    },
  },
  {
    fixtureId: 'tag_damaged',
    qrText: '1d1d1d1d'.repeat(8),
    qrIdHash: '650a8fdfdf7206022f3cd150fc248ff2e3e903408838c341e86b904659c7bf25',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000008',
      tag_status: 'revoked',
      reason: 'tag_damaged',
      rider_name: 'Philippa Dunmore',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Tobias Dunmore',
      ice_phone: '+44 7700 900444',
    },
  },
  {
    fixtureId: 'unrecognised_status_cancelled',
    qrText: '0c0c0c0c'.repeat(8),
    qrIdHash: '91cd330de7ec791115c699caab80bc17e746d64a41abff1034b57c7ad185873c',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000009',
      tag_status: 'cancelled',
      reason: null,
      rider_name: 'Cuthbert Mossgrove',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Winifred Mossgrove',
      ice_phone: '+44 7700 900321',
    },
  },
  {
    fixtureId: 'similar_name_first_club',
    qrText: '2a2a2a2a'.repeat(8),
    qrIdHash: '0611b4c073fe9f6b2de3aa64b2b1cbe6f5ee13516e3229b6527aa039ba3395cf',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000011',
      tag_status: 'valid',
      reason: null,
      rider_name: 'Rowan Ashcombe',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Delphine Ashcombe',
      ice_phone: '+44 7700 900555',
    },
  },
  {
    fixtureId: 'similar_name_second_club',
    qrText: '2b2b2b2b'.repeat(8),
    qrIdHash: '7b620b37ee89e460db0f03f369e03429583290f13bf6e5b0b96921a3ab0593c4',
    isInDemoClub: true,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000012',
      tag_status: 'valid',
      reason: null,
      rider_name: 'Rowan Ashcombe',
      club_name: DEMO_SECOND_CLUB_IN_CLUSTER_NAME,
      ice_name: 'Evander Ashcombe',
      ice_phone: '+44 7700 900666',
    },
  },
  {
    fixtureId: 'other_club',
    qrText: '0f0f0f0f'.repeat(8),
    qrIdHash: '7152f9958a983e3313fb2498d743af1e83a0ff5999650fd341f0368d1678992c',
    isInDemoClub: false,
    tagValidFrom: '2026-01-01',
    tagValidUntil: '2027-12-31',
    wireRider: {
      inventory_number: 'TM-00000010',
      tag_status: 'valid',
      reason: null,
      rider_name: 'Persephone Ridgeway',
      club_name: DEMO_OTHER_CLUB_NAME,
      ice_name: 'Augustus Ridgeway',
      ice_phone: '+44 7700 900654',
    },
  },
];

export function findDemoTagFixture(fixtureId: DemoTagFixtureId): DemoTagFixture {
  const fixture = DEMO_TAG_FIXTURES.find((candidate) => candidate.fixtureId === fixtureId);
  if (fixture === undefined) throw new Error(`Unknown demo tag fixture "${fixtureId}".`);
  return fixture;
}
