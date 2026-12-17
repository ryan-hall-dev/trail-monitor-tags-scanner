import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Linking } from 'react-native';

import EmergencyContactRoute from '../../../app/emergency/[historyId]';
import type { HistoryEntry } from '../../../src/domain/types';
import { buildTelephoneUrl, getFirstName } from '../../../src/features/scan-result/emergencyCall';
import {
  EMERGENCY_TITLE_MAX_FONT_SIZE_MULTIPLIER,
  EmergencyContactScreen,
} from '../../../src/features/scan-result/EmergencyContactScreen';
import { logger } from '../../../src/logging/logger';
import { recordAppActivity } from '../../../src/session/appLock';
import { getById } from '../../../src/storage/historyRepository';
import { renderWithTheme } from '../../components/renderWithTheme';

const mockRouter = {
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => true),
};
const mockSearchParams: { historyId?: string | string[] } = {};
const mockMidnightResetListeners: (() => void)[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockSearchParams,
}));
jest.mock('../../../src/app-shell/AppShellProvider', () => ({
  useMidnightResetSubscription: (listener: () => void) => {
    mockMidnightResetListeners.push(listener);
  },
}));
jest.mock('../../../src/storage/historyRepository', () => ({ getById: jest.fn() }));
jest.mock('../../../src/session/appLock', () => ({ recordAppActivity: jest.fn() }));

const getByIdMock = jest.mocked(getById);
const recordAppActivityMock = jest.mocked(recordAppActivity);

const HISTORY_ID = 'history-entry-1';
const CONTACT_NAME = 'Jamie Morgan';
const CONTACT_PHONE = '+1 (202) 555-0142';

function buildHistoryEntry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: HISTORY_ID,
    qrId: 'qr-id-under-test',
    status: 'valid',
    source: 'offline',
    riderName: 'Alex Morgan',
    clubName: 'Pine Ridge Club',
    emergencyContact: { name: CONTACT_NAME, phone: CONTACT_PHONE },
    scannedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

async function renderLoadedScreen(historyEntry: HistoryEntry | null = buildHistoryEntry()) {
  getByIdMock.mockResolvedValue(historyEntry);
  await renderWithTheme(<EmergencyContactScreen historyId={HISTORY_ID} />, 'light');
  await screen.findByTestId(historyEntry === null ? 'emergency-unavailable' : 'emergency-back');
}

let canOpenUrlSpy: jest.SpyInstance;
let openUrlSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockMidnightResetListeners.length = 0;
  mockRouter.canGoBack.mockReturnValue(true);
  delete mockSearchParams.historyId;
  // Spied only to prove the screen never pre-checks with it.
  canOpenUrlSpy = jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
  openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

afterEach(() => {
  canOpenUrlSpy.mockRestore();
  openUrlSpy.mockRestore();
});

describe('buildTelephoneUrl', () => {
  it.each([
    ['+1 (202) 555-0142', 'tel:+12025550142'],
    ['07700 900123', 'tel:07700900123'],
    ['  +44 7700-900-123 ', 'tel:+447700900123'],
    ['02079460958', 'tel:02079460958'],
  ])('builds a dialable URL from %j', (phoneNumber, expectedUrl) => {
    expect(buildTelephoneUrl(phoneNumber)).toBe(expectedUrl);
  });

  it.each([
    '020 7946 0958 ext. 12',
    '020 7946 0958 ext 12',
    '020 7946 0958 EXT.12',
    '020 7946 0958 extension 12',
    '020 7946 0958 x12',
    '020 7946 0958 X 12',
    '020 7946 0958#12',
    '020 7946 0958 # 12',
    '020 7946 0958;12',
    '020 7946 0958,12',
    '020 7946 0958 ext.',
  ])('drops the extension from %j instead of dialling it', (phoneNumber) => {
    expect(buildTelephoneUrl(phoneNumber)).toBe('tel:02079460958');
  });

  it('keeps the leading + when dropping an extension', () => {
    expect(buildTelephoneUrl('+44 20 7946 0958 x12')).toBe('tel:+442079460958');
  });

  it.each(['1+2', '+44 20+7946 0958', '++44 20 7946 0958', '0207 946 0958 +'])(
    'returns null when %j has a + anywhere but the start',
    (phoneNumber) => {
      expect(buildTelephoneUrl(phoneNumber)).toBeNull();
    },
  );

  it.each(['', '   ', 'n/a', '+', 'ext. 12', '#12'])(
    'returns null when %j has no digits before any extension',
    (phoneNumber) => {
      expect(buildTelephoneUrl(phoneNumber)).toBeNull();
    },
  );
});

describe('getFirstName', () => {
  it('takes the first word', () => {
    expect(getFirstName('  Jamie   Morgan ')).toBe('Jamie');
    expect(getFirstName('Jamie')).toBe('Jamie');
  });
});

describe('EmergencyContactScreen', () => {
  it('shows loading until the history entry arrives', async () => {
    let resolveHistoryEntry: (historyEntry: HistoryEntry | null) => void = () => undefined;
    getByIdMock.mockReturnValue(
      new Promise((resolve) => {
        resolveHistoryEntry = resolve;
      }),
    );
    await renderWithTheme(<EmergencyContactScreen historyId={HISTORY_ID} />, 'light');
    expect(screen.getByTestId('emergency-loading')).toBeOnTheScreen();
    expect(screen.queryByTestId('emergency-call')).toBeNull();

    await act(async () => resolveHistoryEntry(buildHistoryEntry()));
    expect(screen.queryByTestId('emergency-loading')).toBeNull();
    expect(screen.getByTestId('emergency-call')).toBeOnTheScreen();
  });

  it('shows one contact, the rider and club from the stored snapshot', async () => {
    await renderLoadedScreen();
    expect(getByIdMock).toHaveBeenCalledWith(HISTORY_ID);
    expect(screen.getByText('Emergency details')).toBeOnTheScreen();
    expect(screen.getByText('Alex Morgan')).toBeOnTheScreen();
    expect(screen.getByText('Pine Ridge Club')).toBeOnTheScreen();
    expect(screen.getByText(CONTACT_NAME)).toBeOnTheScreen();
    expect(screen.getByText(CONTACT_PHONE)).toBeOnTheScreen();
    expect(screen.getByText('Call Jamie')).toBeOnTheScreen();
    expect(screen.getByLabelText(`Call ${CONTACT_NAME}`)).toBeOnTheScreen();
    expect(screen.getAllByTestId('emergency-call')).toHaveLength(1);
  });

  it('labels the contact card "Primary contact" (shown in caps by the overline style)', async () => {
    await renderLoadedScreen();
    expect(screen.getByText('Primary contact')).toHaveStyle({ textTransform: 'uppercase' });
  });

  it('caps the title size so "Emergency" never breaks inside the word at large text sizes', async () => {
    await renderLoadedScreen();
    expect(screen.getByRole('header', { name: 'Emergency details' })).toHaveProp(
      'maxFontSizeMultiplier',
      EMERGENCY_TITLE_MAX_FONT_SIZE_MULTIPLIER,
    );
  });

  it('renders in dark mode', async () => {
    getByIdMock.mockResolvedValue(buildHistoryEntry());
    await renderWithTheme(<EmergencyContactScreen historyId={HISTORY_ID} />, 'dark');
    expect(await screen.findByText(CONTACT_NAME)).toBeOnTheScreen();
  });

  it('shows "no longer available" with Back when the scan is not found', async () => {
    await renderLoadedScreen(null);
    expect(screen.getByText('This scan is no longer available.')).toBeOnTheScreen();
    expect(screen.queryByTestId('emergency-call')).toBeNull();
    expect(screen.getByTestId('emergency-back')).toBeOnTheScreen();
  });

  it.each<Partial<HistoryEntry>>([
    { emergencyContact: undefined },
    { status: 'unable_to_verify', reason: 'unknown_tag' },
    { status: 'invalid_qr' },
  ])('treats a row without a showable contact as unavailable (%j)', async (overrides) => {
    getByIdMock.mockResolvedValue(buildHistoryEntry(overrides));
    await renderWithTheme(<EmergencyContactScreen historyId={HISTORY_ID} />, 'light');
    expect(await screen.findByTestId('emergency-unavailable')).toBeOnTheScreen();
    expect(screen.queryByText(CONTACT_PHONE)).toBeNull();
    expect(screen.queryByText('Alex Morgan')).toBeNull();
  });

  it('treats a load failure as unavailable and logs only the error kind', async () => {
    const loggerWarnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    getByIdMock.mockRejectedValue(new Error('database wiped'));
    await renderWithTheme(<EmergencyContactScreen historyId={HISTORY_ID} />, 'light');
    expect(await screen.findByTestId('emergency-unavailable')).toBeOnTheScreen();
    expect(loggerWarnSpy).toHaveBeenCalledWith('emergency.load_failed', {
      error: expect.any(Error),
    });
    loggerWarnSpy.mockRestore();
  });

  it('calls the contact with a stripped tel: URL, opening it directly', async () => {
    await renderLoadedScreen();
    await fireEvent.press(screen.getByTestId('emergency-call'));
    expect(canOpenUrlSpy).not.toHaveBeenCalled();
    expect(openUrlSpy).toHaveBeenCalledWith('tel:+12025550142');
    expect(screen.queryByTestId('emergency-call-unavailable')).toBeNull();
    expect(recordAppActivityMock).toHaveBeenCalled();
  });

  it('dials only the main number when the stored number has an extension', async () => {
    const phoneWithExtension = '020 7946 0958 ext. 12';
    await renderLoadedScreen(
      buildHistoryEntry({ emergencyContact: { name: CONTACT_NAME, phone: phoneWithExtension } }),
    );
    expect(screen.getByText(phoneWithExtension)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('emergency-call'));
    expect(openUrlSpy).toHaveBeenCalledWith('tel:02079460958');
  });

  it('shows the phone number larger than body text', async () => {
    await renderLoadedScreen();
    expect(screen.getByText(CONTACT_PHONE)).toHaveStyle({ fontSize: 20, fontWeight: '700' });
  });

  it('shows the number to dial manually when opening the dialer fails, and announces it', async () => {
    const loggerWarnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined);
    openUrlSpy.mockRejectedValue(new Error('dialer unavailable'));
    await renderLoadedScreen();
    expect(announceSpy).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('emergency-call'));
    const callUnavailableMessage = `This device can’t place the call. Dial ${CONTACT_PHONE} manually.`;
    expect(screen.getByTestId('emergency-call-unavailable')).toBeOnTheScreen();
    expect(screen.getByText(callUnavailableMessage)).toBeOnTheScreen();
    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenCalledWith(callUnavailableMessage);
    announceSpy.mockRestore();
    expect(loggerWarnSpy).toHaveBeenCalledWith('emergency.call_failed', {
      error: expect.any(Error),
    });
    loggerWarnSpy.mockRestore();
  });

  it.each(['unknown', '1+2'])(
    'shows %j to dial manually with no Call button when it cannot be dialled safely',
    async (unusablePhoneNumber) => {
      await renderLoadedScreen(
        buildHistoryEntry({ emergencyContact: { name: CONTACT_NAME, phone: unusablePhoneNumber } }),
      );
      expect(screen.queryByTestId('emergency-call')).toBeNull();
      expect(screen.getByText(`Dial ${unusablePhoneNumber} manually.`)).toBeOnTheScreen();
      expect(screen.getByText(unusablePhoneNumber)).toBeOnTheScreen();
      expect(openUrlSpy).not.toHaveBeenCalled();
    },
  );

  it('switches to "no longer available" when history clears at midnight while open', async () => {
    await renderLoadedScreen();
    expect(screen.getByText(CONTACT_NAME)).toBeOnTheScreen();
    expect(mockMidnightResetListeners.length).toBeGreaterThan(0);

    await act(async () => mockMidnightResetListeners.forEach((listener) => listener()));

    expect(screen.getByTestId('emergency-unavailable')).toBeOnTheScreen();
    expect(screen.queryByText(CONTACT_NAME)).toBeNull();
    expect(screen.queryByText(CONTACT_PHONE)).toBeNull();
    expect(screen.queryByTestId('emergency-call')).toBeNull();
    expect(screen.getByTestId('emergency-back')).toBeOnTheScreen();
  });

  it('never dismisses itself', async () => {
    jest.useFakeTimers();
    try {
      await renderLoadedScreen();
      await act(async () => {
        jest.advanceTimersByTime(60 * 60 * 1000);
      });
      expect(screen.getByTestId('emergency-call')).toBeOnTheScreen();
      expect(mockRouter.back).not.toHaveBeenCalled();
      expect(mockRouter.replace).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('Back goes back and records activity', async () => {
    await renderLoadedScreen();
    await fireEvent.press(screen.getByTestId('emergency-back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(recordAppActivityMock).toHaveBeenCalled();
  });

  it('Back falls back to the Scan tab when there is no history to pop', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    await renderLoadedScreen(null);
    await fireEvent.press(screen.getByTestId('emergency-back'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('emergency route', () => {
  it('loads the history entry named in the URL', async () => {
    mockSearchParams.historyId = HISTORY_ID;
    getByIdMock.mockResolvedValue(buildHistoryEntry());
    await renderWithTheme(<EmergencyContactRoute />, 'light');
    expect(await screen.findByText(CONTACT_NAME)).toBeOnTheScreen();
    expect(getByIdMock).toHaveBeenCalledWith(HISTORY_ID);
  });

  it('shows unavailable for a malformed (array) id', async () => {
    mockSearchParams.historyId = [HISTORY_ID, 'other'];
    getByIdMock.mockResolvedValue(null);
    await renderWithTheme(<EmergencyContactRoute />, 'light');
    expect(await screen.findByTestId('emergency-unavailable')).toBeOnTheScreen();
    expect(getByIdMock).toHaveBeenCalledWith('');
  });
});
