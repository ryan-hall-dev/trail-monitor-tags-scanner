import {
  SCAN_STATUSES,
  STATUS_LABELS,
  getStatusPresentation,
} from '../../src/theme/statusPresentation';
import { STATUS_COLORS } from '../../src/theme/tokens';

describe('getStatusPresentation', () => {
  it.each([
    ['valid', 'Valid', 'checkmark'],
    ['expired', 'Expired', 'time-outline'],
    ['revoked', 'Revoked', 'ban-outline'],
    ['unable_to_verify', 'Unable to verify', 'help-outline'],
    ['invalid_qr', 'Invalid QR', 'warning-outline'],
  ] as const)('%s has label %s and icon %s in both schemes', (status, label, iconName) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      expect(getStatusPresentation(status, colorScheme)).toEqual({
        label,
        iconName,
        ...STATUS_COLORS[colorScheme][status],
      });
    }
  });

  it('covers every status', () => {
    expect(Object.keys(STATUS_LABELS).sort()).toEqual([...SCAN_STATUSES].sort());
  });
});
