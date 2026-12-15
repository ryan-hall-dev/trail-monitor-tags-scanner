import { fireEvent, screen } from '@testing-library/react-native';

import { ConnectivityPill, describeLastSync, formatLocalHoursMinutes } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

// Jest pins TZ to Europe/London; 09:40 UTC in December is 09:40 local.
const LAST_SYNCED_AT = '2026-12-16T09:40:00.000Z';

describe('formatLocalHoursMinutes', () => {
  it('formats local hours and minutes with leading zeros', () => {
    expect(formatLocalHoursMinutes('2026-12-16T07:05:00.000Z')).toBe('07:05');
    // British Summer Time: 23:30 UTC is 00:30 local.
    expect(formatLocalHoursMinutes('2026-06-01T23:30:00.000Z')).toBe('00:30');
  });

  it('throws on an invalid timestamp', () => {
    expect(() => formatLocalHoursMinutes('not-a-date')).toThrow(/invalid ISO timestamp/);
  });

  it('describes a missing sync', () => {
    expect(describeLastSync(undefined)).toBe('Not synced yet');
    expect(describeLastSync(LAST_SYNCED_AT)).toBe('Synced 09:40');
  });
});

describe('ConnectivityPill', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('shows Online with the last sync time in %s', async (scheme) => {
    await renderWithTheme(
      <ConnectivityPill isOnline lastSyncedAt={LAST_SYNCED_AT} onSyncPress={jest.fn()} />,
      scheme,
    );
    expect(screen.getByLabelText('Online')).toBeOnTheScreen();
    expect(screen.getByText('Synced 09:40')).toHaveStyle({
      color: SEMANTIC_COLORS[scheme].onHeader,
    });
    expect(
      screen.getByTestId('connectivity-icon-online', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it.each(COLOR_SCHEMES)('shows Offline with the warning icon in %s', async (scheme) => {
    await renderWithTheme(<ConnectivityPill isOnline={false} />, scheme);
    expect(screen.getByLabelText('Offline')).toBeOnTheScreen();
    expect(
      screen.getByTestId('connectivity-icon-offline', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.getByText('Not synced yet')).toBeOnTheScreen();
  });

  it('exposes manual sync as a 44pt button that fires onSyncPress', async () => {
    const onSyncPress = jest.fn();
    await renderWithTheme(
      <ConnectivityPill isOnline lastSyncedAt={LAST_SYNCED_AT} onSyncPress={onSyncPress} />,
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
      <ConnectivityPill isOnline onSyncPress={onSyncPress} isSyncing />,
      'dark',
    );
    const syncButton = screen.getByRole('button', { name: 'Sync now. Not synced yet' });
    expect(syncButton).toBeBusy();
    await fireEvent.press(syncButton);
    expect(onSyncPress).not.toHaveBeenCalled();
  });

  it('has no sync button without onSyncPress', async () => {
    await renderWithTheme(<ConnectivityPill isOnline lastSyncedAt={LAST_SYNCED_AT} />, 'light');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Synced 09:40')).toBeOnTheScreen();
  });
});
