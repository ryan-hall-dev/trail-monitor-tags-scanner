// src/domain/scanStatusRules.ts: the one list of statuses that may show personal data (Q6/Q7).
import { scanStatusAllowsPersonalData } from '../../../src/domain/scanStatusRules';
import type { ScanStatus } from '../../../src/domain/types';

describe('scanStatusAllowsPersonalData', () => {
  it.each<ScanStatus>(['valid', 'expired', 'revoked'])('allows personal data for %s', (status) => {
    expect(scanStatusAllowsPersonalData(status)).toBe(true);
  });

  it.each<ScanStatus>(['unable_to_verify', 'invalid_qr'])(
    'never allows personal data for %s',
    (status) => {
      expect(scanStatusAllowsPersonalData(status)).toBe(false);
    },
  );
});
