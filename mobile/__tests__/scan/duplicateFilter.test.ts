import {
  createDuplicateScanFilter,
  DUPLICATE_SCAN_WINDOW_MILLISECONDS,
} from '../../src/scan/duplicateFilter';

const FIRST_QR_ID = '1'.repeat(64);
const SECOND_QR_ID = '2'.repeat(64);
const FIRST_SCAN_AT = new Date('2026-12-15T12:00:00.000Z');

function millisecondsAfterFirstScan(offsetMilliseconds: number): Date {
  return new Date(FIRST_SCAN_AT.getTime() + offsetMilliseconds);
}

describe('createDuplicateScanFilter', () => {
  it('uses a 10 s window', () => {
    expect(DUPLICATE_SCAN_WINDOW_MILLISECONDS).toBe(10_000);
  });

  it('accepts the first scan of a QR ID', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    expect(duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT)).toBe(false);
  });

  it('ignores the same QR ID at 9.999 s and accepts it again at 10 s', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, millisecondsAfterFirstScan(9_999)),
    ).toBe(true);
    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(
        FIRST_QR_ID,
        millisecondsAfterFirstScan(10_000),
      ),
    ).toBe(false);
  });

  it('does not extend the window with ignored repeats', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, millisecondsAfterFirstScan(5_000));

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(
        FIRST_QR_ID,
        millisecondsAfterFirstScan(10_000),
      ),
    ).toBe(false);
  });

  it('restarts the window from the last accepted scan', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, millisecondsAfterFirstScan(10_000));

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(
        FIRST_QR_ID,
        millisecondsAfterFirstScan(19_999),
      ),
    ).toBe(true);
  });

  it('tracks each QR ID separately', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(SECOND_QR_ID, millisecondsAfterFirstScan(1)),
    ).toBe(false);
  });

  it('keeps separate filters independent', () => {
    const firstDuplicateScanFilter = createDuplicateScanFilter();
    const secondDuplicateScanFilter = createDuplicateScanFilter();
    firstDuplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);

    expect(secondDuplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT)).toBe(
      false,
    );
  });

  it('filters invalid non-tag payloads held in the frame (keyed on the raw payload)', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    const nonTagPayload = 'https://example.com/not-a-tag';

    expect(duplicateScanFilter.shouldIgnoreDuplicateScan(nonTagPayload, FIRST_SCAN_AT)).toBe(false);
    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(nonTagPayload, millisecondsAfterFirstScan(500)),
    ).toBe(true);
  });

  it('accepts a payload again at once after allowPayloadAgain (whitespace-insensitive)', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);
    duplicateScanFilter.shouldIgnoreDuplicateScan(SECOND_QR_ID, FIRST_SCAN_AT);

    duplicateScanFilter.allowPayloadAgain(` ${FIRST_QR_ID}\n`);

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, millisecondsAfterFirstScan(1)),
    ).toBe(false);
    // Only that payload is forgotten, and the new acceptance starts a fresh window.
    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(SECOND_QR_ID, millisecondsAfterFirstScan(1)),
    ).toBe(true);
    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, millisecondsAfterFirstScan(2)),
    ).toBe(true);
  });

  it('does nothing when allowPayloadAgain names a payload it never saw', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    expect(() => duplicateScanFilter.allowPayloadAgain(FIRST_QR_ID)).not.toThrow();
    expect(duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT)).toBe(false);
  });

  it('treats payloads that differ only in surrounding whitespace as the same scan', () => {
    const duplicateScanFilter = createDuplicateScanFilter();
    duplicateScanFilter.shouldIgnoreDuplicateScan(FIRST_QR_ID, FIRST_SCAN_AT);

    expect(
      duplicateScanFilter.shouldIgnoreDuplicateScan(
        `  ${FIRST_QR_ID}\n`,
        millisecondsAfterFirstScan(1),
      ),
    ).toBe(true);
  });
});
