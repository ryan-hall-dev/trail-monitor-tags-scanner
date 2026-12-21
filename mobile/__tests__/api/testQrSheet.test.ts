import {
  buildTestQrSheetPdf,
  FIXTURE_IDS_EXCLUDED_FROM_PRINTED_SHEET,
  listTestQrSheetEntries,
} from '../../scripts/generate-test-qr-sheet';
import { DEMO_INVALID_QR_TEXT, DEMO_TAG_FIXTURES } from '../../src/api/fake/fixtures';

describe('test QR sheet', () => {
  it('lists every printed fixture plus an unregistered tag and an invalid payload', () => {
    const sheetEntries = listTestQrSheetEntries();

    expect(sheetEntries).toHaveLength(
      DEMO_TAG_FIXTURES.length - FIXTURE_IDS_EXCLUDED_FROM_PRINTED_SHEET.length + 2,
    );
    expect(sheetEntries).toHaveLength(12);
    expect(sheetEntries.map((entry) => entry.qrText)).toContain(DEMO_INVALID_QR_TEXT);
    expect(sheetEntries.map((entry) => entry.expectedResultLabel)).toEqual(
      expect.arrayContaining([
        'VALID',
        'EXPIRED (Tag expired)',
        'EXPIRED (Not valid yet)',
        'REVOKED (Subscription not active)',
        'REVOKED (Rider cancelled)',
        'REVOKED (Tag revoked)',
        'REVOKED (Tag damaged)',
        'UNABLE TO VERIFY (unrecognised status)',
        'INVALID QR',
        'TAG NOT FOUND (offline: UNABLE TO VERIFY)',
      ]),
    );
  });

  it('keeps the roster-search-only fixtures off the printed sheet', () => {
    const sheetQrTexts = listTestQrSheetEntries().map((entry) => entry.qrText);
    const excludedFixtures = DEMO_TAG_FIXTURES.filter((fixture) =>
      FIXTURE_IDS_EXCLUDED_FROM_PRINTED_SHEET.includes(fixture.fixtureId),
    );

    expect(excludedFixtures).toHaveLength(2);
    for (const excludedFixture of excludedFixtures) {
      expect(sheetQrTexts).not.toContain(excludedFixture.qrText);
    }
  });

  it('never prints the other club rider name', () => {
    const otherClubRiderName = DEMO_TAG_FIXTURES.find((fixture) => !fixture.isInDemoClub)?.wireRider
      .rider_name;

    expect(otherClubRiderName).toBeDefined();
    expect(buildTestQrSheetPdf(listTestQrSheetEntries())).not.toContain(otherClubRiderName);
  });

  it('builds a well-formed single-page PDF with correct cross-reference offsets', () => {
    const pdfDocument = buildTestQrSheetPdf(listTestQrSheetEntries());

    expect(pdfDocument.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfDocument.trimEnd().endsWith('%%EOF')).toBe(true);
    const crossReferenceOffset = Number(/startxref\n(\d+)\n/.exec(pdfDocument)?.[1]);
    expect(pdfDocument.slice(crossReferenceOffset, crossReferenceOffset + 4)).toBe('xref');
    const objectOffsets = [...pdfDocument.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) =>
      Number(match[1]),
    );
    expect(objectOffsets).toHaveLength(6);
    objectOffsets.forEach((objectOffset, objectIndex) => {
      expect(pdfDocument.slice(objectOffset).startsWith(`${objectIndex + 1} 0 obj`)).toBe(true);
    });
  });

  it('refuses more entries than fit on one page', () => {
    const tooManyEntries = Array.from({ length: 13 }, () => listTestQrSheetEntries()[0]);

    expect(() => buildTestQrSheetPdf(tooManyEntries)).toThrow(/fits 12 entries/);
  });
});
