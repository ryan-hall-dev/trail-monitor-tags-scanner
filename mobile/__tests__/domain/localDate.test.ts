import { isSameLocalDay } from '../../src/domain/localDate';

// Jest pins TZ to Europe/London (GMT in December, BST from 2026-03-29).
describe('isSameLocalDay', () => {
  it('is true for two times on the same local day', () => {
    expect(isSameLocalDay(new Date(2026, 11, 16, 0, 0), new Date(2026, 11, 16, 23, 59))).toBe(true);
  });

  it('is false across local midnight', () => {
    expect(isSameLocalDay(new Date(2026, 11, 16, 23, 59), new Date(2026, 11, 17, 0, 0))).toBe(
      false,
    );
  });

  it('is false for the same day and month in another year', () => {
    expect(isSameLocalDay(new Date(2025, 11, 16, 12, 0), new Date(2026, 11, 16, 12, 0))).toBe(
      false,
    );
  });

  it('uses the local day, not the UTC day, during summer time', () => {
    // 23:30 UTC on 1 Jun is 00:30 BST on 2 Jun.
    expect(isSameLocalDay(new Date('2026-06-01T23:30:00Z'), new Date(2026, 5, 2, 12, 0))).toBe(
      true,
    );
  });
});
