// Printable test-QR sheet (plan Q31): one QR per demo fixture plus an unregistered tag and a non-tag
// payload, each labelled with the result the demo build should show. DEMO DATA ONLY.
//   npx tsx scripts/generate-test-qr-sheet.ts [output.pdf]
// Writes a single A4 PDF using only the built-in Helvetica fonts, so no PDF library is needed.
// Default output is the OS temp dir, so the sheet is never committed by accident.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import QRCode from 'qrcode';

import {
  DEMO_ACCEPTED_ACTIVATION_CODE,
  DEMO_INVALID_QR_TEXT,
  DEMO_TAG_FIXTURES,
  DEMO_UNREGISTERED_QR_TEXT,
  type DemoTagFixtureId,
} from '../src/api/fake/fixtures';

export interface TestQrSheetEntry {
  qrText: string;
  expectedResultLabel: string;
  detailLines: string[];
}

const EXPECTED_RESULT_LABEL_BY_FIXTURE_ID: Record<DemoTagFixtureId, string> = {
  valid_with_emergency_contact: 'VALID',
  valid_without_emergency_contact: 'VALID (no ICE contact)',
  expired: 'EXPIRED (Tag expired)',
  not_yet_valid: 'EXPIRED (Not valid yet)',
  rider_inactive: 'REVOKED (Subscription not active)',
  rider_cancelled: 'REVOKED (Rider cancelled)',
  revoked: 'REVOKED (Tag revoked)',
  tag_damaged: 'REVOKED (Tag damaged)',
  unrecognised_status_cancelled: 'UNABLE TO VERIFY (unrecognised status)',
  similar_name_first_club: 'VALID',
  similar_name_second_club: 'VALID',
  other_club: 'UNABLE TO VERIFY (other club)',
};

// Roster-search riders only: no physical QR is needed, and the sheet holds 12 entries.
export const FIXTURE_IDS_EXCLUDED_FROM_PRINTED_SHEET: readonly DemoTagFixtureId[] = [
  'similar_name_first_club',
  'similar_name_second_club',
];

export function listTestQrSheetEntries(): TestQrSheetEntry[] {
  const printedFixtures = DEMO_TAG_FIXTURES.filter(
    (fixture) => !FIXTURE_IDS_EXCLUDED_FROM_PRINTED_SHEET.includes(fixture.fixtureId),
  );
  const fixtureEntries = printedFixtures.map((fixture) => ({
    qrText: fixture.qrText,
    expectedResultLabel: EXPECTED_RESULT_LABEL_BY_FIXTURE_ID[fixture.fixtureId],
    detailLines: [
      fixture.isInDemoClub ? fixture.wireRider.rider_name : 'No rider shown',
      fixture.wireRider.club_name,
      `Backend status: ${fixture.wireRider.tag_status}`,
      `Backend reason: ${fixture.wireRider.reason ?? 'none'}`,
    ],
  }));
  return [
    ...fixtureEntries,
    {
      qrText: DEMO_UNREGISTERED_QR_TEXT,
      expectedResultLabel: 'TAG NOT FOUND (offline: UNABLE TO VERIFY)',
      detailLines: ['No rider shown', 'Tag exists in no club'],
    },
    {
      qrText: DEMO_INVALID_QR_TEXT,
      expectedResultLabel: 'INVALID QR',
      detailLines: ['Not a 64-hex tag ID'],
    },
  ];
}

// ---- Minimal PDF writer (A4, points; PDF y grows upwards) ----

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const PAGE_MARGIN = 36;
const GRID_COLUMN_COUNT = 3;
const GRID_CELL_HEIGHT = 170;
const GRID_TOP = PAGE_HEIGHT - PAGE_MARGIN - 56;
const QR_DRAWN_SIZE = 110;
const QR_QUIET_ZONE_MODULES = 4;
const LABEL_FONT_SIZE = 9;
const DETAIL_FONT_SIZE = 8;
const LINE_SPACING = 11;

function escapePdfText(text: string): string {
  if (!/^[\x20-\x7e]*$/.test(text)) throw new Error('PDF sheet text must be printable ASCII.');
  return text.replace(/[\\()]/g, (character) => `\\${character}`);
}

function drawText(fontName: 'F1' | 'F2', fontSize: number, x: number, y: number, text: string) {
  return `BT /${fontName} ${fontSize} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfText(text)}) Tj ET`;
}

function drawQrCode(qrText: string, left: number, top: number): string {
  const qrModules = QRCode.create(qrText, { errorCorrectionLevel: 'M' }).modules;
  const moduleCountWithQuietZone = qrModules.size + 2 * QR_QUIET_ZONE_MODULES;
  const moduleSize = QR_DRAWN_SIZE / moduleCountWithQuietZone;
  const darkModuleRectangles: string[] = [];
  for (let row = 0; row < qrModules.size; row += 1) {
    for (let column = 0; column < qrModules.size; column += 1) {
      if (!qrModules.get(row, column)) continue;
      const x = left + (column + QR_QUIET_ZONE_MODULES) * moduleSize;
      const y = top - (row + 1 + QR_QUIET_ZONE_MODULES) * moduleSize;
      // Slight overlap avoids hairline gaps between modules in some viewers.
      const drawnModuleSize = (moduleSize + 0.05).toFixed(3);
      darkModuleRectangles.push(
        `${x.toFixed(3)} ${y.toFixed(3)} ${drawnModuleSize} ${drawnModuleSize} re`,
      );
    }
  }
  return ['0 0 0 rg', ...darkModuleRectangles, 'f'].join('\n');
}

function buildPageContent(sheetEntries: TestQrSheetEntry[]): string {
  const cellWidth = (PAGE_WIDTH - 2 * PAGE_MARGIN) / GRID_COLUMN_COUNT;
  const contentLines = [
    drawText(
      'F2',
      14,
      PAGE_MARGIN,
      PAGE_HEIGHT - PAGE_MARGIN - 14,
      'Trail Monitor Tags: demo test QR sheet',
    ),
    drawText(
      'F1',
      DETAIL_FONT_SIZE,
      PAGE_MARGIN,
      PAGE_HEIGHT - PAGE_MARGIN - 30,
      `Synthetic riders for the demo build only (EXPO_PUBLIC_DEMO_MODE=1). Demo activation code: ${DEMO_ACCEPTED_ACTIVATION_CODE}`,
    ),
  ];
  sheetEntries.forEach((sheetEntry, entryIndex) => {
    const cellLeft = PAGE_MARGIN + (entryIndex % GRID_COLUMN_COUNT) * cellWidth;
    const cellTop = GRID_TOP - Math.floor(entryIndex / GRID_COLUMN_COUNT) * GRID_CELL_HEIGHT;
    const qrLeft = cellLeft + (cellWidth - QR_DRAWN_SIZE) / 2;
    contentLines.push(drawQrCode(sheetEntry.qrText, qrLeft, cellTop));
    const textLeft = cellLeft + 8;
    let textBaseline = cellTop - QR_DRAWN_SIZE - LINE_SPACING;
    contentLines.push(
      drawText('F2', LABEL_FONT_SIZE, textLeft, textBaseline, sheetEntry.expectedResultLabel),
    );
    for (const detailLine of sheetEntry.detailLines) {
      textBaseline -= LINE_SPACING;
      contentLines.push(drawText('F1', DETAIL_FONT_SIZE, textLeft, textBaseline, detailLine));
    }
  });
  return contentLines.join('\n');
}

export function buildTestQrSheetPdf(sheetEntries: TestQrSheetEntry[]): string {
  const maximumEntryCount =
    GRID_COLUMN_COUNT * Math.floor((GRID_TOP - PAGE_MARGIN) / GRID_CELL_HEIGHT);
  if (sheetEntries.length > maximumEntryCount) {
    throw new Error(
      `The test QR sheet fits ${maximumEntryCount} entries on one page; got ${sheetEntries.length}.`,
    );
  }
  const pageContent = buildPageContent(sheetEntries);
  const pdfObjects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${pageContent.length} >>\nstream\n${pageContent}\nendstream`,
  ];
  // Everything is ASCII, so string length equals byte offset.
  let pdfDocument = '%PDF-1.4\n';
  const objectByteOffsets = pdfObjects.map((pdfObject, objectIndex) => {
    const objectByteOffset = pdfDocument.length;
    pdfDocument += `${objectIndex + 1} 0 obj\n${pdfObject}\nendobj\n`;
    return objectByteOffset;
  });
  const crossReferenceOffset = pdfDocument.length;
  pdfDocument += `xref\n0 ${pdfObjects.length + 1}\n0000000000 65535 f \n`;
  pdfDocument += objectByteOffsets
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdfDocument += `trailer\n<< /Size ${pdfObjects.length + 1} /Root 1 0 R >>\nstartxref\n${crossReferenceOffset}\n%%EOF\n`;
  return pdfDocument;
}

function main(): void {
  const outputPath = resolve(process.argv[2] ?? join(tmpdir(), 'tmt-test-qr-sheet.pdf'));
  if (!outputPath.endsWith('.pdf')) throw new Error('The output path must end in .pdf.');
  writeFileSync(outputPath, buildTestQrSheetPdf(listTestQrSheetEntries()), 'ascii');
  console.log(`Wrote the demo test QR sheet to ${outputPath}`);
}

if (require.main === module) main();
