// Find rider mode (session 2): roster name search, select -> confirm, roster match on confirm. Uses
// the real in-memory roster database; only the API client and session are stubbed.
import { fireEvent, screen } from '@testing-library/react-native';

import type { ApiClient, ReportTagRequest, ReportTagResult } from '../../../src/api/ApiClient';
import { getSharedApiClient } from '../../../src/api/createApiClient';
import type { RosterEntry } from '../../../src/domain/types';
import { ReportTagScreen } from '../../../src/features/report-tag/ReportTagScreen';
import { logger } from '../../../src/logging/logger';
import { getAuthenticationCredentials } from '../../../src/session/deviceSession';
import { closeDatabase, openEncryptedDatabase } from '../../../src/storage/database';
import { clearRoster, replaceRoster } from '../../../src/storage/rosterRepository';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));
jest.mock('../../../src/session/deviceSession', () => ({
  getAuthenticationCredentials: jest.fn(),
  wipeDevice: jest.fn(),
}));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));

const ROWAN_FIRST_CLUB_HASH = '1'.repeat(64);
const ROWAN_SECOND_CLUB_HASH = '2'.repeat(64);
const NO_NUMBER_HASH = '3'.repeat(64);
const BAD_NUMBER_HASH = '4'.repeat(64);
const ROSTER: RosterEntry[] = [
  {
    qrIdHash: ROWAN_FIRST_CLUB_HASH,
    riderName: 'Rowan Ashcombe',
    clubName: 'Ridgeway MTB',
    tagStatus: 'valid',
    inventoryNumber: 'TM-00000011',
  },
  {
    qrIdHash: ROWAN_SECOND_CLUB_HASH,
    riderName: 'Rowan Ashcombe',
    clubName: 'Downland Riders',
    tagStatus: 'valid',
    inventoryNumber: 'TM-00000012',
  },
  {
    qrIdHash: NO_NUMBER_HASH,
    riderName: 'Marlow Older',
    clubName: 'Ridgeway MTB',
    tagStatus: 'valid',
  },
  {
    qrIdHash: BAD_NUMBER_HASH,
    riderName: 'Zed Badnumber',
    clubName: 'Ridgeway MTB',
    tagStatus: 'valid',
    inventoryNumber: 'ABC-123',
  },
];
const ROSTER_META = {
  validUntil: '2027-01-01T00:00:00.000Z',
  syncedAt: '2026-12-20T00:00:00.000Z',
};

const reportTagMock = jest.fn<Promise<ReportTagResult>, [ReportTagRequest, ...unknown[]]>();

beforeEach(async () => {
  jest.clearAllMocks();
  await openEncryptedDatabase();
  await replaceRoster(ROSTER, ROSTER_META);
  const unused = jest.fn();
  jest.mocked(getSharedApiClient).mockReturnValue({
    activateDevice: unused,
    lookupTag: unused,
    downloadRoster: unused,
    reportTag: reportTagMock,
  } as unknown as ApiClient);
  jest.mocked(getAuthenticationCredentials).mockResolvedValue({
    scannerUuid: 'u',
    authenticationToken: 't',
  });
  reportTagMock.mockResolvedValue({ status: 'reported' });
});

async function openFindRider() {
  await fireEvent.press(screen.getByTestId('report-tag-switch-mode-button'));
}

async function search(query: string) {
  await fireEvent.changeText(screen.getByTestId('report-tag-rider-search-input'), query);
}

const resultRowTestId = (qrIdHash: string) => `report-tag-rider-result-${qrIdHash}`;

describe.each(COLOR_SCHEMES)('Find rider (%s)', (colorScheme) => {
  it('switches between the two modes and shows the sync note and the hint', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    expect(screen.getByText('Out of date? Sync the roster from Settings first.')).toBeTruthy();
    expect(
      screen.getByText('Rider not in the roster? Let them continue and contact Trail Monitor.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('report-tag-number-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('report-tag-switch-mode-button'));
    expect(screen.getByTestId('report-tag-number-input')).toBeTruthy();
  });

  it('finds riders by case-insensitive substring and shows name and club', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await search('ASHC');
    expect(await screen.findByLabelText('Rowan Ashcombe, Ridgeway MTB')).toBeTruthy();
    expect(screen.getByLabelText('Rowan Ashcombe, Downland Riders')).toBeTruthy();
    expect(screen.queryByText('Marlow Older')).toBeNull();
  });

  it('shows "No riders found" for a query without matches', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await search('zzz');
    expect(await screen.findByText('No riders found')).toBeTruthy();
  });

  it('tells the marshal when no roster is downloaded', async () => {
    await clearRoster();
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    expect(
      await screen.findByText(
        'No roster downloaded on this device yet. Enter the tag number instead.',
      ),
    ).toBeTruthy();
  });

  it('keeps riders unselectable until a reason is chosen', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await search('Rowan');
    const row = await screen.findByTestId(resultRowTestId(ROWAN_FIRST_CLUB_HASH));
    expect(row.props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('Choose a reason to select a rider.')).toBeTruthy();
    await fireEvent.press(row);
    expect(screen.queryByTestId('report-tag-confirm')).toBeNull();
  });

  it('selecting a rider goes straight to confirm with name, club, number and reason', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await fireEvent.press(screen.getByTestId('report-tag-reason-lost'));
    await search('rowan');
    await fireEvent.press(await screen.findByTestId(resultRowTestId(ROWAN_SECOND_CLUB_HASH)));
    await screen.findByTestId('report-tag-confirm');
    expect(screen.getByText('TM-00000012')).toBeTruthy();
    expect(await screen.findByTestId('report-tag-roster-match-name')).toBeTruthy();
    expect(screen.getByText('Rowan Ashcombe')).toBeTruthy();
    expect(screen.getByText('Downland Riders')).toBeTruthy();
    expect(screen.getByText('Lost')).toBeTruthy();
  });

  it('shows a row without a tag number disabled with a note, and it cannot be selected', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await fireEvent.press(screen.getByTestId('report-tag-reason-damaged'));
    await search('marlow');
    const row = await screen.findByTestId(resultRowTestId(NO_NUMBER_HASH));
    expect(screen.getByText('No tag number on file')).toBeTruthy();
    expect(row.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(row);
    expect(screen.queryByTestId('report-tag-confirm')).toBeNull();
  });

  it('treats a roster number that fails the entry rule as no tag number: disabled, never selected', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await fireEvent.press(screen.getByTestId('report-tag-reason-damaged'));
    await search('zed');
    const row = await screen.findByTestId(resultRowTestId(BAD_NUMBER_HASH));
    expect(screen.getByText('No tag number on file')).toBeTruthy();
    expect(row.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(row);
    expect(screen.queryByTestId('report-tag-confirm')).toBeNull();
    expect(screen.getByTestId('report-tag-rider-search-input')).toBeTruthy();
  });

  it('a typed number found in the roster shows rider and club on confirm', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await fireEvent.changeText(screen.getByTestId('report-tag-number-input'), 'tm-00000011');
    await fireEvent.press(screen.getByTestId('report-tag-reason-stolen'));
    await fireEvent.press(screen.getByTestId('report-tag-continue-button'));
    expect(await screen.findByTestId('report-tag-roster-match-name')).toBeTruthy();
    expect(screen.getByText('Ridgeway MTB')).toBeTruthy();
  });

  it('a typed number not in the roster shows "Not in your roster" and can still be sent', async () => {
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await fireEvent.changeText(screen.getByTestId('report-tag-number-input'), 'TM-00009999');
    await fireEvent.press(screen.getByTestId('report-tag-reason-damaged'));
    await fireEvent.press(screen.getByTestId('report-tag-continue-button'));
    expect(await screen.findByText('Not in your roster')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    await screen.findByTestId('report-tag-result');
    expect(reportTagMock).toHaveBeenCalledTimes(1);
  });

  it('sends exactly inventory_number and reason after a roster selection, and logs no PII', async () => {
    const logSpies = [
      jest.spyOn(logger, 'debug'),
      jest.spyOn(logger, 'info'),
      jest.spyOn(logger, 'warn'),
      jest.spyOn(logger, 'error'),
    ];
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await fireEvent.press(screen.getByTestId('report-tag-reason-lost'));
    await search('Ashcombe');
    await fireEvent.press(await screen.findByTestId(resultRowTestId(ROWAN_FIRST_CLUB_HASH)));
    await screen.findByTestId('report-tag-roster-match-name');
    await fireEvent.press(screen.getByTestId('report-tag-send-button'));
    await screen.findByTestId('report-tag-result');

    expect(reportTagMock.mock.calls[0][0]).toEqual({
      inventoryNumber: 'TM-00000011',
      reason: 'lost',
    });
    const loggedText = JSON.stringify(logSpies.flatMap((spy) => spy.mock.calls)).toLowerCase();
    for (const forbidden of ['ashcombe', 'rowan', 'ridgeway', '00000011', 'tm-']) {
      expect(loggedText).not.toContain(forbidden);
    }
  });

  it('logs only a bare event when the roster cannot be read', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    await renderWithTheme(<ReportTagScreen />, colorScheme);
    await openFindRider();
    await closeDatabase();
    await search('secretname');
    expect(
      await screen.findByText('The roster could not be read. Enter the tag number instead.'),
    ).toBeTruthy();
    expect(JSON.stringify(warnSpy.mock.calls).toLowerCase()).not.toContain('secretname');
  });
});
