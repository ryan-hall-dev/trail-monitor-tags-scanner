import { formatRosterValidUntil } from '../../../src/features/onboarding/formatRosterValidUntil';

// Jest pins TZ to Europe/London (jest.config.js); December is GMT, so UTC equals local time.
const NOW = new Date('2026-12-16T09:40:00.000Z');

describe('formatRosterValidUntil', () => {
  it('shows only the time when the roster expires today', () => {
    expect(formatRosterValidUntil('2026-12-16T23:59:00.000Z', NOW)).toBe('23:59');
  });

  it('adds the day and month when it expires on another day', () => {
    expect(formatRosterValidUntil('2026-12-17T00:00:00.000Z', NOW)).toBe('17 Dec, 00:00');
  });

  it('throws on an unparseable timestamp', () => {
    expect(() => formatRosterValidUntil('not-a-date', NOW)).toThrow('invalid ISO timestamp');
  });
});
