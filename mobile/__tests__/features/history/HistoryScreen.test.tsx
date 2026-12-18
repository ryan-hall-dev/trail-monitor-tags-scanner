import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import HistoryTabScreen from '../../../app/(tabs)/history';
import { useMidnightResetSubscription } from '../../../src/app-shell/AppShellProvider';
import type { HistoryEntry } from '../../../src/domain/types';
import {
  HISTORY_LOAD_FAILED_TEXT,
  NO_SCANS_TODAY_TEXT,
  REAUTHENTICATION_FAILED_BANNER_TEST_ID,
  REAUTHENTICATION_FAILED_TEXT,
  VIEW_EMERGENCY_CONTACT_PROMPT_REASON,
} from '../../../src/features/history/HistoryScreen';
import { logger } from '../../../src/logging/logger';
import { requestReauthentication } from '../../../src/session/reauth';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import {
  closeDatabase,
  DatabaseNotOpenError,
  DatabaseWipedError,
  openEncryptedDatabase,
} from '../../../src/storage/database';
import {
  clearAllHistory,
  getTodayStats,
  insertScanSnapshot,
  listToday,
} from '../../../src/storage/historyRepository';
import { pinDateOnly } from '../../../test-support/pinDateOnly';
import { renderWithTheme } from '../../components/renderWithTheme';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn() },
    // Runs the callback on mount (and when it changes), like a screen gaining focus.
    useFocusEffect: (focusCallback: () => void) => useEffect(focusCallback, [focusCallback]),
  };
});
jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useMidnightResetSubscription: jest.fn(),
}));
jest.mock('../../../src/session/reauth', () => ({ requestReauthentication: jest.fn() }));
jest.mock('../../../src/storage/historyRepository', () => {
  const actualRepository = jest.requireActual<
    typeof import('../../../src/storage/historyRepository')
  >('../../../src/storage/historyRepository');
  return {
    ...actualRepository,
    listToday: jest.fn(actualRepository.listToday),
    getTodayStats: jest.fn(actualRepository.getTodayStats),
  };
});

const { router } = jest.requireMock<{ router: { push: jest.Mock } }>('expo-router');
const requestReauthenticationMock = jest.mocked(requestReauthentication);
const listTodayMock = jest.mocked(listToday);
const getTodayStatsMock = jest.mocked(getTodayStats);
const useMidnightResetSubscriptionMock = jest.mocked(useMidnightResetSubscription);

// Local times in Europe/London (pinned in jest.config.js). Only Date is faked.
const NOW = new Date(2026, 11, 16, 15, 0, 0);
function atLocalTime(hours: number, minutes: number): string {
  return new Date(2026, 11, 16, hours, minutes, 0).toISOString();
}

// Synthetic people only.
const VALID_WITH_CONTACT: HistoryEntry = {
  id: 'history-valid',
  scannedAt: atLocalTime(14, 32),
  qrId: 'a'.repeat(64),
  status: 'valid',
  source: 'online',
  riderName: 'Jamie Example',
  clubName: 'Example Club',
  emergencyContact: { name: 'Contact Example', phone: '+10000000000' },
};
const EXPIRED_WITHOUT_CONTACT: HistoryEntry = {
  id: 'history-expired',
  scannedAt: atLocalTime(14, 10),
  qrId: 'b'.repeat(64),
  status: 'expired',
  source: 'offline',
  riderName: 'Sam Sample',
  clubName: 'Sample Club',
};
const REVOKED_WITH_CONTACT: HistoryEntry = {
  id: 'history-revoked',
  scannedAt: atLocalTime(13, 5),
  qrId: 'c'.repeat(64),
  status: 'revoked',
  source: 'offline',
  riderName: 'Alex Placeholder',
  clubName: 'Placeholder Club',
  emergencyContact: { name: 'Second Contact', phone: '+10000000001' },
};
const UNABLE_TO_VERIFY: HistoryEntry = {
  id: 'history-unable',
  scannedAt: atLocalTime(12, 0),
  qrId: 'd'.repeat(64),
  status: 'unable_to_verify',
  reason: 'roster_expired',
  source: 'offline',
};
const INVALID_QR: HistoryEntry = {
  id: 'history-invalid',
  scannedAt: atLocalTime(9, 45),
  qrId: 'not-a-tag',
  status: 'invalid_qr',
};
const ALL_ENTRIES_OLDEST_FIRST = [
  INVALID_QR,
  UNABLE_TO_VERIFY,
  REVOKED_WITH_CONTACT,
  EXPIRED_WITHOUT_CONTACT,
  VALID_WITH_CONTACT,
];

async function insertEntries(entries: readonly HistoryEntry[]) {
  for (const entry of entries) await insertScanSnapshot(entry);
}

async function renderHistoryScreen() {
  const renderResult = await renderWithTheme(<HistoryTabScreen />, 'light');
  await screen.findByTestId('history-list');
  // Wait for the first load to settle (stats card or an error/empty state).
  await act(async () => {});
  return renderResult;
}

function getLatestMidnightResetListener(): () => void {
  const latestCall = useMidnightResetSubscriptionMock.mock.calls.at(-1);
  if (latestCall === undefined) throw new Error('The screen did not subscribe to midnight resets.');
  return latestCall[0];
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(async () => {
  pinDateOnly(NOW);
  jest.clearAllMocks();
  hydrateAppSettingsFromStorage();
  requestReauthenticationMock.mockResolvedValue(true);
  await openEncryptedDatabase();
});

afterEach(async () => {
  jest.useRealTimers();
  await closeDatabase();
});

describe('HistoryScreen', () => {
  it('shows the total, unique riders and per-status counts for today', async () => {
    await insertEntries([...ALL_ENTRIES_OLDEST_FIRST, { ...VALID_WITH_CONTACT, id: 'second' }]);
    await renderHistoryScreen();

    const statsCard = screen.getByTestId('history-stats');
    // Valid twice (same tag), Expired and Revoked: 3 riders. Unable/Invalid rows never count.
    const totals = within(statsCard).getByLabelText('6 scans today, 3 unique riders');
    expect(totals).toBeOnTheScreen();
    expect(within(totals).getByText('6')).toBeOnTheScreen();
    expect(within(totals).getByText('3')).toBeOnTheScreen();
    expect(within(totals).getByText('unique riders')).toBeOnTheScreen();
    expect(within(statsCard).getByLabelText('Valid, 2')).toBeOnTheScreen();
    expect(within(statsCard).getByLabelText('Expired, 1')).toBeOnTheScreen();
    expect(within(statsCard).getByLabelText('Revoked, 1')).toBeOnTheScreen();
    expect(within(statsCard).getByLabelText('Unable to verify, 1')).toBeOnTheScreen();
    expect(within(statsCard).getByLabelText('Invalid QR, 1')).toBeOnTheScreen();
  });

  it('uses the singular for one scan of one rider', async () => {
    await insertEntries([VALID_WITH_CONTACT]);
    await renderHistoryScreen();

    expect(screen.getByLabelText('1 scan today, 1 unique rider')).toBeOnTheScreen();
  });

  it('loads the list and the stats one after the other, for the same day', async () => {
    await renderHistoryScreen();

    expect(listTodayMock).toHaveBeenCalledTimes(1);
    expect(getTodayStatsMock).toHaveBeenCalledTimes(1);
    expect(listTodayMock.mock.invocationCallOrder[0]).toBeLessThan(
      getTodayStatsMock.mock.invocationCallOrder[0],
    );
    expect(getTodayStatsMock.mock.calls[0][0]).toBe(listTodayMock.mock.calls[0][0]);
  });

  it('lists today only, newest first, with the local time', async () => {
    await insertEntries([
      ...ALL_ENTRIES_OLDEST_FIRST,
      {
        ...VALID_WITH_CONTACT,
        id: 'yesterday',
        scannedAt: new Date(2026, 11, 15, 23, 0).toISOString(),
      },
    ]);
    await renderHistoryScreen();

    const renderedRowIds = screen
      .getAllByTestId(/^history-row-history-/)
      .map((row) => row.props.testID as string);
    expect(renderedRowIds).toEqual([
      'history-row-history-valid',
      'history-row-history-expired',
      'history-row-history-revoked',
      'history-row-history-unable',
      'history-row-history-invalid',
    ]);
    expect(screen.queryByTestId('history-row-yesterday')).toBeNull();
    expect(within(screen.getByTestId('history-row-history-valid')).getByText('14:32')).toBeTruthy();
  });

  it('shows rider name, club and source only on Valid, Expired and Revoked rows', async () => {
    await insertEntries(ALL_ENTRIES_OLDEST_FIRST);
    await renderHistoryScreen();

    const validRow = within(screen.getByTestId('history-row-history-valid'));
    expect(validRow.getByText('Jamie Example')).toBeTruthy();
    expect(validRow.getByText('Example Club')).toBeTruthy();
    expect(validRow.getByText('Online')).toBeTruthy();

    const expiredRow = within(screen.getByTestId('history-row-history-expired'));
    expect(expiredRow.getByText('Sam Sample')).toBeTruthy();
    expect(expiredRow.getByText('Offline')).toBeTruthy();

    const unableRow = within(screen.getByTestId('history-row-history-unable'));
    expect(unableRow.getByText('Offline roster expired')).toBeTruthy();
    expect(unableRow.getByText('Unable to verify')).toBeTruthy();

    const invalidRow = within(screen.getByTestId('history-row-history-invalid'));
    // Neutral row text plus the status badge.
    expect(invalidRow.getAllByText('Invalid QR')).toHaveLength(2);
    expect(invalidRow.queryByText(/Online|Offline/)).toBeNull();
  });

  it('labels a club_inactive row "No active clubs"', async () => {
    listTodayMock.mockResolvedValueOnce([{ ...UNABLE_TO_VERIFY, reason: 'club_inactive' }]);
    await renderHistoryScreen();
    expect(screen.getByText('No active clubs')).toBeTruthy();
  });

  it('never renders personal data on Unable to verify or Invalid QR rows', async () => {
    // The DB refuses personal data on these rows, so feed it past the repository.
    listTodayMock.mockResolvedValueOnce([
      { ...UNABLE_TO_VERIFY, riderName: 'Leaked Name', clubName: 'Leaked Club' },
      {
        ...INVALID_QR,
        riderName: 'Other Leak',
        emergencyContact: { name: 'Leaked Contact', phone: '+10000000002' },
      },
    ]);
    await renderHistoryScreen();

    expect(screen.queryByText(/Leaked|Other Leak/)).toBeNull();
    expect(screen.queryByLabelText(/Leaked|Other Leak/)).toBeNull();
    expect(screen.queryByTestId('history-row-chevron-history-invalid')).toBeNull();
    await fireEvent.press(screen.getByTestId('history-row-history-invalid'));
    expect(requestReauthenticationMock).not.toHaveBeenCalled();
  });

  it('shows a chevron and a button only on rows with an emergency contact', async () => {
    await insertEntries(ALL_ENTRIES_OLDEST_FIRST);
    await renderHistoryScreen();

    const rowIdsWithChevron = ['history-valid', 'history-revoked'];
    for (const entry of ALL_ENTRIES_OLDEST_FIRST) {
      const chevron = screen.queryByTestId(`history-row-chevron-${entry.id}`, {
        includeHiddenElements: true,
      });
      const row = screen.getByTestId(`history-row-${entry.id}`);
      const chevronSpace = screen.queryByTestId(`history-row-chevron-space-${entry.id}`);
      if (rowIdsWithChevron.includes(entry.id)) {
        expect(chevron).not.toBeNull();
        expect(chevronSpace).toBeNull();
        expect(row).toHaveProp('accessibilityRole', 'button');
      } else {
        expect(chevron).toBeNull();
        expect(row).toHaveProp('accessibilityRole', 'text');
      }
    }
  });

  it('reserves the chevron width on rows without one, so the time column aligns', async () => {
    await insertEntries(ALL_ENTRIES_OLDEST_FIRST);
    await renderHistoryScreen();

    for (const entryId of ['history-expired', 'history-unable', 'history-invalid']) {
      expect(screen.getByTestId(`history-row-chevron-space-${entryId}`)).toHaveStyle({
        width: 24,
      });
    }
  });

  it('labels rows for VoiceOver', async () => {
    await insertEntries(ALL_ENTRIES_OLDEST_FIRST);
    await renderHistoryScreen();

    expect(
      screen.getByRole('button', { name: '14:32, Valid, Jamie Example, Example Club, Online' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText('14:10, Expired, Sam Sample, Sample Club, Offline'),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText('12:00, Unable to verify, Offline roster expired, Offline'),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('09:45, Invalid QR, Invalid QR')).toBeOnTheScreen();
  });

  it('re-authenticates, then opens the emergency contact', async () => {
    await insertEntries([VALID_WITH_CONTACT]);
    await renderHistoryScreen();

    await fireEvent.press(screen.getByTestId('history-row-history-valid'));

    expect(requestReauthenticationMock).toHaveBeenCalledWith(VIEW_EMERGENCY_CONTACT_PROMPT_REASON);
    expect(router.push).toHaveBeenCalledWith('/emergency/history-valid');
  });

  it('stays on History with a message when re-authentication fails', async () => {
    requestReauthenticationMock.mockResolvedValue(false);
    await insertEntries([REVOKED_WITH_CONTACT]);
    await renderHistoryScreen();

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));

    expect(requestReauthenticationMock).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByText(REAUTHENTICATION_FAILED_TEXT)).toBeOnTheScreen();
    expect(REAUTHENTICATION_FAILED_TEXT).toBe(
      'Couldn’t confirm it’s you. Tap the scan again to view the emergency contact.',
    );
    expect(screen.getByTestId(REAUTHENTICATION_FAILED_BANNER_TEST_ID)).toBeOnTheScreen();
  });

  it('announces the failure to VoiceOver each time the banner appears', async () => {
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    requestReauthenticationMock.mockResolvedValue(false);
    await insertEntries([REVOKED_WITH_CONTACT]);
    await renderHistoryScreen();
    expect(announceSpy).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenCalledWith(REAUTHENTICATION_FAILED_TEXT);

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    expect(announceSpy).toHaveBeenCalledTimes(2);
    announceSpy.mockRestore();
  });

  it('shows the failure as an alert banner over the list, outside it, so rows do not move', async () => {
    requestReauthenticationMock.mockResolvedValue(false);
    await insertEntries([REVOKED_WITH_CONTACT]);
    await renderHistoryScreen();

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));

    const banner = screen.getByTestId(REAUTHENTICATION_FAILED_BANNER_TEST_ID);
    expect(banner).toHaveStyle({ position: 'absolute' });
    expect(within(banner).getByRole('alert')).toHaveTextContent(REAUTHENTICATION_FAILED_TEXT);
    expect(within(screen.getByTestId('history-list')).queryByRole('alert')).toBeNull();
  });

  it('dismisses the banner, and clears it on the next attempt', async () => {
    requestReauthenticationMock.mockResolvedValue(false);
    await insertEntries([REVOKED_WITH_CONTACT]);
    await renderHistoryScreen();

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(REAUTHENTICATION_FAILED_TEXT)).toBeNull();

    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    expect(screen.getByText(REAUTHENTICATION_FAILED_TEXT)).toBeOnTheScreen();
    requestReauthenticationMock.mockResolvedValue(true);
    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    expect(screen.queryByText(REAUTHENTICATION_FAILED_TEXT)).toBeNull();
  });

  it('ignores more taps while the prompt is showing', async () => {
    const pendingReauthentication = deferred<boolean>();
    requestReauthenticationMock.mockReturnValue(pendingReauthentication.promise);
    await insertEntries([VALID_WITH_CONTACT, REVOKED_WITH_CONTACT]);
    await renderHistoryScreen();

    const validRow = screen.getByTestId('history-row-history-valid');
    await fireEvent.press(validRow);
    await fireEvent.press(validRow);
    await fireEvent.press(screen.getByTestId('history-row-history-revoked'));
    expect(requestReauthenticationMock).toHaveBeenCalledTimes(1);
    expect(validRow).toBeDisabled();

    await act(async () => pendingReauthentication.resolve(true));
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/emergency/history-valid');
    expect(screen.getByTestId('history-row-history-valid')).not.toBeDisabled();
  });

  it('shows the empty state when there are no scans today', async () => {
    await renderHistoryScreen();

    expect(screen.getByText(NO_SCANS_TODAY_TEXT)).toBeOnTheScreen();
    expect(screen.getByLabelText('0 scans today, 0 unique riders')).toBeOnTheScreen();
  });

  it('reloads after the midnight clear', async () => {
    await insertEntries([VALID_WITH_CONTACT]);
    await renderHistoryScreen();
    expect(screen.getByTestId('history-row-history-valid')).toBeOnTheScreen();

    await clearAllHistory();
    await act(async () => getLatestMidnightResetListener()());

    expect(screen.queryByTestId('history-row-history-valid')).toBeNull();
    expect(screen.getByText(NO_SCANS_TODAY_TEXT)).toBeOnTheScreen();
    expect(screen.getByLabelText('0 scans today, 0 unique riders')).toBeOnTheScreen();
  });

  it('shows a retryable error on a storage failure and logs only the error kind', async () => {
    const loggerErrorSpy = jest.spyOn(logger, 'error').mockImplementation(() => {});
    listTodayMock.mockRejectedValueOnce(new TypeError('row 1 Jamie Example broke'));
    await insertEntries([VALID_WITH_CONTACT]);
    await renderHistoryScreen();

    expect(screen.getByText(HISTORY_LOAD_FAILED_TEXT)).toBeOnTheScreen();
    expect(screen.queryByTestId('history-row-history-valid')).toBeNull();
    expect(loggerErrorSpy).toHaveBeenCalledWith('history.load_failed', { errorKind: 'TypeError' });

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => {});

    expect(screen.queryByText(HISTORY_LOAD_FAILED_TEXT)).toBeNull();
    expect(screen.getByTestId('history-row-history-valid')).toBeOnTheScreen();
    loggerErrorSpy.mockRestore();
  });

  it.each([
    ['wiped', new DatabaseWipedError()],
    ['not open', new DatabaseNotOpenError()],
  ])('shows the empty state quietly when the database is %s', async (_case, storageError) => {
    const loggerErrorSpy = jest.spyOn(logger, 'error');
    listTodayMock.mockRejectedValueOnce(storageError);
    await renderHistoryScreen();

    expect(screen.getByText(NO_SCANS_TODAY_TEXT)).toBeOnTheScreen();
    expect(screen.queryByText(HISTORY_LOAD_FAILED_TEXT)).toBeNull();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    loggerErrorSpy.mockRestore();
  });

  it('shows the empty state when the database is really closed', async () => {
    await closeDatabase();
    await renderHistoryScreen();

    expect(screen.getByText(NO_SCANS_TODAY_TEXT)).toBeOnTheScreen();
  });
});
