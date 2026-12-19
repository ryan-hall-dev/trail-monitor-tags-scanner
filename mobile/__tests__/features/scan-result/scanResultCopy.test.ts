import type { ScanResult, TagReason } from '../../../src/domain/types';
import {
  buildResultAnnouncement,
  describeAutoResetCountdown,
  describeRiderDetailLine,
  getAutoReturnSeconds,
  getNoPersonalDataExplanation,
} from '../../../src/features/scan-result/scanResultCopy';

function buildScanResult(overrides: Partial<ScanResult>): ScanResult {
  return {
    status: 'expired',
    source: 'online',
    qrId: 'qr-id-under-test',
    riderName: 'Alex Morgan',
    scannedAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

describe('Expired / Revoked reason lines', () => {
  const REASON_CASES: readonly [TagReason, 'expired' | 'revoked', string][] = [
    ['expired', 'expired', 'Tag expired'],
    ['not_yet_valid', 'expired', 'Not valid yet'],
    ['rider_inactive', 'revoked', 'Subscription not active'],
    ['rider_cancelled', 'revoked', 'Rider cancelled'],
    ['tag_revoked', 'revoked', 'Tag revoked'],
    ['tag_damaged', 'revoked', 'Tag damaged. Ask the club.'],
  ];

  it.each(REASON_CASES)('%s on %s gives "%s", also announced', (tagReason, status, line) => {
    const scanResult = buildScanResult({ status, tagReason });
    expect(describeRiderDetailLine(scanResult)).toBe(line);
    expect(buildResultAnnouncement(scanResult)).toContain(line);
  });

  it.each([
    ['expired', 'Tag expired'],
    ['revoked', 'Tag revoked'],
  ] as const)('a missing reason on %s gives the generic line', (status, line) => {
    expect(describeRiderDetailLine(buildScanResult({ status }))).toBe(line);
  });

  it('keeps the membership line on Valid', () => {
    expect(
      describeRiderDetailLine(
        buildScanResult({
          status: 'valid',
          tagReason: 'expired',
          membershipValidUntil: '2027-12-31',
        }),
      ),
    ).toBe('Membership valid until 31 Dec 2027');
  });
});

describe('no-personal-data explanations', () => {
  it('titles an online 404 "Tag not found" and announces it', () => {
    const scanResult = buildScanResult({ status: 'invalid_qr', invalidQrCause: 'tag_not_found' });
    expect(getNoPersonalDataExplanation(scanResult)).toEqual({
      title: 'Tag not found',
      detail: 'This tag isn’t registered with the clubs on this scanner.',
      nextAction: 'scan_next',
    });
    expect(buildResultAnnouncement(scanResult)).toBe(
      'Invalid QR. Tag not found. Tap Next Scan to continue, or Home to leave.',
    );
  });

  it('keeps the malformed QR title', () => {
    const scanResult = buildScanResult({ status: 'invalid_qr', invalidQrCause: 'not_a_tmt_code' });
    expect(getNoPersonalDataExplanation(scanResult).title).toBe(
      'This isn’t a Trail Monitor Tags code',
    );
    expect(getNoPersonalDataExplanation(buildScanResult({ status: 'invalid_qr' })).title).toBe(
      'This isn’t a Trail Monitor Tags code',
    );
  });

  it('shows No active clubs for club_inactive', () => {
    const explanation = getNoPersonalDataExplanation(
      buildScanResult({ status: 'unable_to_verify', reason: 'club_inactive' }),
    );
    expect(explanation.title).toBe('No active clubs');
    expect(explanation.detail).toBe('This scanner has no active clubs. Ask your platform admin.');
  });

  it('keeps the offline roster wording for an unknown tag', () => {
    const explanation = getNoPersonalDataExplanation(
      buildScanResult({ status: 'unable_to_verify', reason: 'unknown_tag', source: 'offline' }),
    );
    expect(explanation.title).toBe('Not on the offline roster');
    expect(explanation.nextAction).toBe('sync_now');
  });
});

describe('auto return timing and copy', () => {
  it('returns Home after 10s on Valid and 30s on every other status', () => {
    expect(getAutoReturnSeconds('valid')).toBe(10);
    for (const status of ['expired', 'revoked', 'invalid_qr', 'unable_to_verify'] as const) {
      expect(getAutoReturnSeconds(status)).toBe(30);
    }
  });

  it('words the countdown as returning to Home', () => {
    expect(describeAutoResetCountdown(7)).toBe('Returning to Home in 7s');
  });

  it.each(['valid', 'expired', 'revoked', 'invalid_qr', 'unable_to_verify'] as const)(
    'ends a %s announcement with the Next Scan / Home prompt',
    (status) => {
      expect(buildResultAnnouncement(buildScanResult({ status }))).toMatch(
        /Tap Next Scan to continue, or Home to leave\.$/,
      );
    },
  );
});
