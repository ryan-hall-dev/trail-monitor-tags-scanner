import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DEMO_CLUB_CLUSTER_NAME,
  DEMO_CLUB_NAME,
  DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
  DEMO_FIXTURE_SENTINEL,
  DEMO_INVALID_QR_TEXT,
  DEMO_TAG_FIXTURES,
  DEMO_UNREGISTERED_QR_TEXT,
  findDemoTagFixture,
} from '../../src/api/fake/fixtures';
import { lookupResponseSchema, rosterResponseSchema } from '../../src/api/schemas';
import { computeQrIdHash } from '../../scripts/compute-fixture-qr-hashes';

const SIXTY_FOUR_LOWERCASE_HEX = /^[0-9a-f]{64}$/;
const mobileDirectory = join(__dirname, '..', '..');

describe('demo fixtures', () => {
  it.each(DEMO_TAG_FIXTURES.map((fixture) => [fixture.fixtureId, fixture] as const))(
    '%s has a 64-hex QR text and the precomputed hash of the text itself',
    (_fixtureId, fixture) => {
      expect(fixture.qrText).toMatch(SIXTY_FOUR_LOWERCASE_HEX);
      expect(fixture.qrIdHash).toBe(computeQrIdHash(fixture.qrText));
    },
  );

  it('hashes the QR text, not its hex-decoded bytes', () => {
    const fixture = findDemoTagFixture('valid_with_emergency_contact');
    const { createHash } = jest.requireActual<typeof import('node:crypto')>('node:crypto');
    const hexDecodedHash = createHash('sha256')
      .update(Buffer.from(fixture.qrText, 'hex'))
      .digest('hex');

    expect(fixture.qrIdHash).not.toBe(hexDecodedHash);
    expect(computeQrIdHash(fixture.qrText.toUpperCase())).toBe(fixture.qrIdHash);
  });

  it('uses unique QR texts and hashes', () => {
    const allQrTexts = [
      ...DEMO_TAG_FIXTURES.map((fixture) => fixture.qrText),
      DEMO_UNREGISTERED_QR_TEXT,
    ];
    expect(new Set(allQrTexts).size).toBe(allQrTexts.length);
    expect(new Set(DEMO_TAG_FIXTURES.map((fixture) => fixture.qrIdHash)).size).toBe(
      DEMO_TAG_FIXTURES.length,
    );
    expect(DEMO_UNREGISTERED_QR_TEXT).toMatch(SIXTY_FOUR_LOWERCASE_HEX);
    expect(DEMO_INVALID_QR_TEXT).not.toMatch(SIXTY_FOUR_LOWERCASE_HEX);
  });

  it('covers every scenario the plan asks for', () => {
    const demoClubStatuses = DEMO_TAG_FIXTURES.filter((fixture) => fixture.isInDemoClub).map(
      (fixture) => fixture.wireRider.tag_status,
    );
    expect(demoClubStatuses).toEqual(
      expect.arrayContaining(['valid', 'expired', 'revoked', 'cancelled']),
    );
    const demoClubReasons = DEMO_TAG_FIXTURES.filter((fixture) => fixture.isInDemoClub).map(
      (fixture) => fixture.wireRider.reason,
    );
    expect(demoClubReasons).toEqual(
      expect.arrayContaining([
        'expired',
        'not_yet_valid',
        'rider_inactive',
        'rider_cancelled',
        'tag_revoked',
        'tag_damaged',
      ]),
    );
    // The fail-safe fixture: a tag_status the app does not know.
    expect(findDemoTagFixture('unrecognised_status_cancelled').wireRider.tag_status).toBe(
      'cancelled',
    );
    const otherClubFixture = findDemoTagFixture('other_club');
    expect(otherClubFixture.isInDemoClub).toBe(false);
    expect(otherClubFixture.wireRider.club_name).not.toBe(DEMO_CLUB_NAME);
    expect(findDemoTagFixture('valid_without_emergency_contact').wireRider.ice_name).toBeNull();
  });

  it.each(DEMO_TAG_FIXTURES.map((fixture) => [fixture.fixtureId, fixture] as const))(
    '%s validates against the lookup schema',
    (_fixtureId, fixture) => {
      expect(lookupResponseSchema.safeParse({ data: fixture.wireRider }).success).toBe(true);
    },
  );

  it('validates as a roster against the roster schema', () => {
    const parsedRoster = rosterResponseSchema.safeParse({
      data: DEMO_TAG_FIXTURES.map((fixture) => ({
        qr_id_hash: fixture.qrIdHash,
        ...fixture.wireRider,
        valid_from: fixture.tagValidFrom,
        valid_until: fixture.tagValidUntil,
      })),
      meta: {
        club_cluster: { id: 1, name: DEMO_CLUB_CLUSTER_NAME },
        valid_until: '2026-12-16T00:00:00+00:00',
      },
    });

    expect(parsedRoster.success).toBe(true);
  });

  it('keeps the bundle-check markers in sync with scripts/check-no-demo-in-prod.sh', () => {
    const bundleCheckScript = readFileSync(
      join(mobileDirectory, 'scripts', 'check-no-demo-in-prod.sh'),
      'utf8',
    );
    const fixturesSource = readFileSync(
      join(mobileDirectory, 'src', 'api', 'fake', 'fixtures.ts'),
      'utf8',
    );

    expect(DEMO_FIXTURE_SENTINEL).toBe('TMT_DEMO_FIXTURE_SENTINEL');
    expect(bundleCheckScript).toContain(`DEMO_SENTINEL='${DEMO_FIXTURE_SENTINEL}'`);
    expect(bundleCheckScript).toContain(`DEMO_RIDER_NAME='${DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME}'`);
    expect(fixturesSource).toContain(DEMO_FIXTURE_SENTINEL);
    expect(findDemoTagFixture('valid_with_emergency_contact').wireRider.rider_name).toBe(
      DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
    );
  });
});
