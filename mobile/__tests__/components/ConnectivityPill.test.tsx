import { fireEvent, screen } from '@testing-library/react-native';

import { ConnectivityPill, describeLastSync, formatLocalHoursMinutes } from '../../src/components';
import { describeHeaderSyncStatus } from '../../src/components/ConnectivityPill';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

// Jest pins TZ to Europe/London; 09:40 UTC in December is 09:40 local.
const NOW = new Date('2026-12-16T12:00:00.000Z');
const LAST_SYNCED_AT = '2026-12-16T09:40:00.000Z';
const LAST_SYNCED_YESTERDAY_AT = '2026-12-15T07:12:00.000Z';
const ROSTER_VALID_UNTIL = '2026-12-17T00:00:00.000Z';
const ROSTER_EXPIRED_AT = '2026-12-16T11:59:59.000Z';

describe('formatLocalHoursMinutes', () => {
  it('formats local hours and minutes with leading zeros', () => {
    expect(formatLocalHoursMinutes('2026-12-16T07:05:00.000Z')).toBe('07:05');
    // British Summer Time: 23:30 UTC is 00:30 local.
    expect(formatLocalHoursMinutes('2026-06-01T23:30:00.000Z')).toBe('00:30');
  });

  it('throws on an invalid timestamp', () => {
    expect(() => formatLocalHoursMinutes('not-a-date')).toThrow(/invalid ISO timestamp/);
  });
});

describe('describeLastSync', () => {
  it('describes a missing sync and a sync today with the time only', () => {
    expect(describeLastSync(undefined, NOW)).toBe('Not synced yet');
    expect(describeLastSync(LAST_SYNCED_AT, NOW)).toBe('Synced 09:40');
  });

  it('adds the day when the last sync was not today (regression)', () => {
    expect(describeLastSync(LAST_SYNCED_YESTERDAY_AT, NOW)).toBe('Synced 15 Dec 07:12');
  });

  it('uses the local day, not the UTC day', () => {
    // 23:30 UTC on 1 June is 00:30 on 2 June in London (BST).
    expect(describeLastSync('2026-06-01T23:30:00.000Z', new Date('2026-06-02T08:00:00.000Z'))).toBe(
      'Synced 00:30',
    );
  });
});

describe('describeHeaderSyncStatus', () => {
  const synced = {
    lastSyncedAt: LAST_SYNCED_AT,
    rosterValidUntil: ROSTER_VALID_UNTIL,
    hasLastSyncFailed: false,
    now: NOW,
  };

  it('shows the last sync while the roster is valid', () => {
    expect(describeHeaderSyncStatus(synced)).toEqual({
      visibleText: 'Synced 09:40',
      accessibilityText: 'Synced 09:40',
      isWarning: false,
    });
  });

  it.each([
    ['missing (purged after expiry, lastSyncedAt kept)', undefined],
    ['in the past', ROSTER_EXPIRED_AT],
    ['exactly now', NOW.toISOString()],
    ['unparsable', 'not-a-date'],
  ])('says No offline roster when rosterValidUntil is %s (regression)', (_label, validUntil) => {
    expect(describeHeaderSyncStatus({ ...synced, rosterValidUntil: validUntil })).toEqual({
      visibleText: 'No offline roster',
      accessibilityText: 'No offline roster',
      isWarning: true,
    });
  });

  it('keeps No offline roster visible after a failed sync and announces the failure', () => {
    expect(
      describeHeaderSyncStatus({ ...synced, rosterValidUntil: undefined, hasLastSyncFailed: true }),
    ).toEqual({
      visibleText: 'No offline roster',
      accessibilityText: 'No offline roster. Last sync failed',
      isWarning: true,
    });
  });

  it('shows a short failed state with the last good sync time', () => {
    expect(describeHeaderSyncStatus({ ...synced, hasLastSyncFailed: true })).toEqual({
      visibleText: 'Sync failed · 09:40',
      accessibilityText: 'Sync failed. Synced 09:40',
      isWarning: true,
    });
    expect(
      describeHeaderSyncStatus({
        ...synced,
        lastSyncedAt: LAST_SYNCED_YESTERDAY_AT,
        hasLastSyncFailed: true,
      }).visibleText,
    ).toBe('Sync failed · 15 Dec 07:12');
    expect(
      describeHeaderSyncStatus({ ...synced, lastSyncedAt: undefined, hasLastSyncFailed: true })
        .visibleText,
    ).toBe('Sync failed');
  });
});

describe('ConnectivityPill', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('shows Online with the last sync time in %s', async (scheme) => {
    await renderWithTheme(
      <ConnectivityPill
        isOnline
        lastSyncedAt={LAST_SYNCED_AT}
        rosterValidUntil={ROSTER_VALID_UNTIL}
        hasLastSyncFailed={false}
        onSyncPress={jest.fn()}
        now={NOW}
      />,
      scheme,
    );
    expect(screen.getByLabelText('Online')).toBeOnTheScreen();
    expect(screen.getByText('Synced 09:40')).toHaveStyle({
      color: SEMANTIC_COLORS[scheme].onHeader,
    });
    expect(
      screen.getByTestId('connectivity-icon-online', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(
      screen.queryByTestId('sync-status-icon-warning', { includeHiddenElements: true }),
    ).toBeNull();
  });

  it.each(COLOR_SCHEMES)('shows Offline with the warning icon in %s', async (scheme) => {
    await renderWithTheme(
      <ConnectivityPill
        isOnline={false}
        rosterValidUntil={undefined}
        hasLastSyncFailed={false}
        now={NOW}
      />,
      scheme,
    );
    expect(screen.getByLabelText('Offline')).toBeOnTheScreen();
    expect(
      screen.getByTestId('connectivity-icon-offline', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('shows no Online/Offline indicator while the network state is unknown (regression)', async () => {
    await renderWithTheme(
      <ConnectivityPill
        isOnline="unknown"
        lastSyncedAt={LAST_SYNCED_AT}
        rosterValidUntil={ROSTER_VALID_UNTIL}
        hasLastSyncFailed={false}
        now={NOW}
      />,
      'light',
    );
    expect(screen.queryByLabelText('Offline')).toBeNull();
    expect(screen.queryByLabelText('Online')).toBeNull();
    expect(screen.getByLabelText('Synced 09:40')).toBeOnTheScreen();
  });

  it.each(COLOR_SCHEMES)(
    'says No offline roster with a warning icon when the roster expired in %s (regression)',
    async (scheme) => {
      await renderWithTheme(
        <ConnectivityPill
          isOnline
          lastSyncedAt={LAST_SYNCED_AT}
          rosterValidUntil={undefined}
          hasLastSyncFailed={false}
          onSyncPress={jest.fn()}
          now={NOW}
        />,
        scheme,
      );
      expect(screen.queryByText('Synced 09:40')).toBeNull();
      expect(screen.getByText('No offline roster')).toHaveStyle({
        color: SEMANTIC_COLORS[scheme].onHeader,
      });
      expect(screen.getByRole('button', { name: 'Sync now. No offline roster' })).toBeTruthy();
      expect(
        screen.getByTestId('sync-status-icon-warning', { includeHiddenElements: true }),
      ).toBeTruthy();
    },
  );

  it('shows the failed state on the pill and clears it once the sync succeeds', async () => {
    const pillProps = {
      isOnline: true,
      lastSyncedAt: LAST_SYNCED_AT,
      rosterValidUntil: ROSTER_VALID_UNTIL,
      onSyncPress: jest.fn(),
      now: NOW,
    };
    const failedRender = await renderWithTheme(
      <ConnectivityPill {...pillProps} hasLastSyncFailed />,
      'dark',
    );
    expect(screen.getByText('Sync failed · 09:40')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Sync now. Sync failed. Synced 09:40' }),
    ).toBeOnTheScreen();

    await failedRender.unmount();
    await renderWithTheme(<ConnectivityPill {...pillProps} hasLastSyncFailed={false} />, 'dark');
    expect(screen.queryByText(/Sync failed/)).toBeNull();
    expect(screen.getByText('Synced 09:40')).toBeOnTheScreen();
  });

  it('exposes manual sync as a 44pt button that fires onSyncPress', async () => {
    const onSyncPress = jest.fn();
    await renderWithTheme(
      <ConnectivityPill
        isOnline
        lastSyncedAt={LAST_SYNCED_AT}
        rosterValidUntil={ROSTER_VALID_UNTIL}
        hasLastSyncFailed={false}
        onSyncPress={onSyncPress}
        now={NOW}
      />,
      'light',
    );
    const syncButton = screen.getByRole('button', { name: 'Sync now. Synced 09:40' });
    expect(syncButton).toHaveStyle({ minHeight: 44 });
    await fireEvent.press(syncButton);
    expect(onSyncPress).toHaveBeenCalledTimes(1);
  });

  it('ignores presses and announces busy while syncing', async () => {
    const onSyncPress = jest.fn();
    await renderWithTheme(
      <ConnectivityPill
        isOnline
        rosterValidUntil={undefined}
        hasLastSyncFailed={false}
        onSyncPress={onSyncPress}
        isSyncing
        now={NOW}
      />,
      'dark',
    );
    const syncButton = screen.getByRole('button', { name: 'Sync now. No offline roster' });
    expect(syncButton).toBeBusy();
    await fireEvent.press(syncButton);
    expect(onSyncPress).not.toHaveBeenCalled();
  });

  it('has no sync button without onSyncPress', async () => {
    await renderWithTheme(
      <ConnectivityPill
        isOnline
        lastSyncedAt={LAST_SYNCED_AT}
        rosterValidUntil={ROSTER_VALID_UNTIL}
        hasLastSyncFailed={false}
        now={NOW}
      />,
      'light',
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Synced 09:40')).toBeOnTheScreen();
  });
});
