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

export const DEMO_CLUB_NAME = 'Demo Valley Riders';
export const DEMO_OTHER_CLUB_NAME = 'Other Ridge Riders';

// Documented demo activation codes (not real codes; real ones only ever come from env).
export const DEMO_ACCEPTED_ACTIVATION_CODE = 'DEMO-ACTIVATE';
export const DEMO_SCANNER_UUID = '0d3e0000-0000-4000-8000-000000000001';

// A tag that exists in no club (lookup 404, not in the roster) and a payload that is not a tag.
export const DEMO_UNREGISTERED_QR_TEXT = '0123456789abcdef'.repeat(4);
export const DEMO_INVALID_QR_TEXT = 'https://example.com/not-a-trail-monitor-tag';

export type DemoTagFixtureId =
  | 'valid_with_emergency_contact'
  | 'valid_without_emergency_contact'
  | 'expired'
  | 'revoked'
  | 'unrecognised_status_cancelled'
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
  wireRider: LookupRiderWireBody;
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
      tag_status: 'valid',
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
      tag_status: 'valid',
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
      tag_status: 'expired',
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
      tag_status: 'revoked',
      rider_name: 'Imogen Stonecrop',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Rufus Stonecrop',
      ice_phone: '+44 7700 900789',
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
      tag_status: 'cancelled',
      rider_name: 'Cuthbert Mossgrove',
      club_name: DEMO_CLUB_NAME,
      ice_name: 'Winifred Mossgrove',
      ice_phone: '+44 7700 900321',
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
      tag_status: 'valid',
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
