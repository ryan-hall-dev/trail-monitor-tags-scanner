import { normalizeQrPayload } from '../../src/scan/payload';

const LOWERCASE_QR_ID = '0a11ce00'.repeat(8);

describe('normalizeQrPayload', () => {
  it('accepts 64 lowercase hex characters unchanged', () => {
    expect(normalizeQrPayload(LOWERCASE_QR_ID)).toBe(LOWERCASE_QR_ID);
  });

  it('lowercases uppercase and mixed-case hex', () => {
    expect(normalizeQrPayload(LOWERCASE_QR_ID.toUpperCase())).toBe(LOWERCASE_QR_ID);
    expect(normalizeQrPayload('0A11cE00'.repeat(8))).toBe(LOWERCASE_QR_ID);
  });

  it('ignores surrounding whitespace and newlines', () => {
    expect(normalizeQrPayload(`  ${LOWERCASE_QR_ID}\n`)).toBe(LOWERCASE_QR_ID);
    expect(normalizeQrPayload(`\t${LOWERCASE_QR_ID}\r\n`)).toBe(LOWERCASE_QR_ID);
  });

  it.each([
    ['empty text', ''],
    ['whitespace only', '   '],
    ['63 hex characters', LOWERCASE_QR_ID.slice(1)],
    ['65 hex characters', `${LOWERCASE_QR_ID}0`],
    ['a non-hex character', `${LOWERCASE_QR_ID.slice(1)}g`],
    ['whitespace inside', `${LOWERCASE_QR_ID.slice(0, 32)} ${LOWERCASE_QR_ID.slice(33)}`],
    ['a URL', 'https://example.com/not-a-trail-monitor-tag'],
    ['a 0x prefix', `0x${LOWERCASE_QR_ID.slice(2)}`],
  ])('rejects %s', (_description, rawPayload) => {
    expect(normalizeQrPayload(rawPayload)).toBeNull();
  });
});

// The backend validates qr_id as 64 hex characters, case-insensitive (lookup 422 otherwise). The app
// must accept exactly the same set, so a 422 invalid_qr can never be reached from a scan.
describe('normalizeQrPayload matches the backend 64-hex rule', () => {
  const BACKEND_QR_ID_PATTERN = /^[0-9a-f]{64}$/i;

  it.each([
    LOWERCASE_QR_ID,
    LOWERCASE_QR_ID.toUpperCase(),
    '0A11cE00'.repeat(8),
    'f'.repeat(64),
    '0'.repeat(64),
    'g'.repeat(64),
    'f'.repeat(63),
    'f'.repeat(65),
    `${'f'.repeat(63)}-`,
    '',
  ])('accepts the same inputs as the backend: %s', (rawPayload) => {
    expect(normalizeQrPayload(rawPayload) !== null).toBe(BACKEND_QR_ID_PATTERN.test(rawPayload));
  });
});
