import {
  describeAppVersion,
  describeRosterValidUntil,
  describeSyncError,
  shortenScannerUuid,
} from '../../../src/features/settings/settingsPresentation';

// Jest pins TZ to Europe/London (jest.config.js); December is GMT, so local time equals UTC.
const NOW = new Date('2026-12-16T10:00:00Z');

describe('shortenScannerUuid', () => {
  it('keeps the first 8 characters', () => {
    expect(shortenScannerUuid('0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0')).toBe('0f1e2d3c');
  });

  it('says Unknown when there is no UUID', () => {
    expect(shortenScannerUuid(undefined)).toBe('Unknown');
  });
});

describe('describeRosterValidUntil', () => {
  it.each([
    [undefined, 'No roster'],
    ['2026-12-16T23:59:00Z', 'Today 23:59'],
    ['2026-12-17T00:00:00Z', 'Tomorrow 00:00'],
    ['2026-12-18T06:05:00Z', '18 Dec 06:05'],
  ])('describes %s as %s', (rosterValidUntil, expectedText) => {
    expect(describeRosterValidUntil(rosterValidUntil, NOW)).toBe(expectedText);
  });
});

describe('describeSyncError', () => {
  it.each([
    ['NetworkError', 'Couldn’t reach Trail Monitor Tags. Check the connection and try again.'],
    ['ContractError', 'The server sent an unexpected reply. Try again later.'],
    ['ClubInactiveError', 'This scanner has no active clubs. Ask your platform admin.'],
    ['DatabaseWipedError', 'Sync didn’t finish. Try again.'],
    [undefined, 'Sync didn’t finish. Try again.'],
  ])('describes %s', (lastErrorKind, expectedText) => {
    expect(describeSyncError(lastErrorKind)).toBe(expectedText);
  });
});

describe('describeAppVersion', () => {
  it.each([
    ['1.0.0', '12', '1.0.0 (12)'],
    ['1.0.0', null, '1.0.0'],
    ['1.0.0', undefined, '1.0.0'],
    [undefined, undefined, 'Unknown'],
  ] as const)('formats %s + %s', (appVersion, buildNumber, expectedText) => {
    expect(describeAppVersion(appVersion, buildNumber)).toBe(expectedText);
  });
});
