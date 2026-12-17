import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Alert, ScrollView, type AlertButton } from 'react-native';

import { useRosterSync } from '../../../src/app-shell/AppShellProvider';
import {
  DEACTIVATION_ERROR_MESSAGE_TEST_ID,
  PREFERENCE_SAVE_FAILED_MESSAGE,
  PREFERENCE_SAVE_FAILED_MESSAGE_DURATION_MILLISECONDS,
  PRIVACY_NOTE,
  SettingsScreen,
} from '../../../src/features/settings/SettingsScreen';
import {
  DEACTIVATION_CONFIRM_TITLE,
  DEACTIVATION_NOT_CONFIRMED_MESSAGE,
  DEACTIVATION_REAUTHENTICATION_REASON,
  DEACTIVATION_WARNING,
} from '../../../src/features/settings/useDeviceDeactivation';
import type { RosterSyncController, SyncOutcome } from '../../../src/session/rosterSync';
import { wipeDevice } from '../../../src/session/deviceSession';
import { requestReauthentication } from '../../../src/session/reauth';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
  type SessionState,
} from '../../../src/session/sessionStore';
import {
  hydrateAppSettingsFromStorage,
  getCurrentSettings,
  useAppSettings,
} from '../../../src/settings/settingsStore';
import { getSettings } from '../../../src/storage/settingsStorage';
import { keyValueStoreModuleMock } from '../../../test-support/keyValueStoreMock';
import { pinDateOnly } from '../../../test-support/pinDateOnly';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.2.3' }, platform: { ios: { buildNumber: '45' } } },
}));
jest.mock('../../../src/app-shell/AppShellProvider', () => ({ useRosterSync: jest.fn() }));
jest.mock('../../../src/session/deviceSession', () => ({
  ...jest.requireActual('../../../src/session/deviceSession'),
  wipeDevice: jest.fn(),
}));
jest.mock('../../../src/session/reauth', () => ({
  ...jest.requireActual('../../../src/session/reauth'),
  requestReauthentication: jest.fn(),
}));

const syncNowMock = jest.fn<Promise<SyncOutcome>, Parameters<RosterSyncController['syncNow']>>();
const wipeDeviceMock = jest.mocked(wipeDevice);
const requestReauthenticationMock = jest.mocked(requestReauthentication);

const SCANNER_UUID = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
// Only Date is faked; a test that needs fake timers switches to full fake timers itself.
const PINNED_NOW = new Date('2026-12-16T12:00:00Z');
const ACTIVATED_SESSION: Partial<SessionState> = {
  activationState: 'activated',
  isPasscodeSet: true,
  isLocked: false,
  clubName: 'Pine Ridge Club',
  scannerUuid: SCANNER_UUID,
  isOnline: true,
  // Jest pins TZ to Europe/London: GMT in December. PINNED_NOW keeps the sync today's and the
  // roster usable.
  rosterSyncStatus: {
    state: 'idle',
    lastSyncedAt: '2026-12-16T09:40:00Z',
    rosterValidUntil: '2026-12-16T23:59:00Z',
  },
};

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

/** Spies on Alert.alert and returns a way to press one of the last alert's buttons. */
function spyOnAlert() {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const pressAlertButton = async (buttonText: string) => {
    const lastAlertButtons = (alertSpy.mock.lastCall?.[2] ?? []) as AlertButton[];
    const alertButton = lastAlertButtons.find((button) => button.text === buttonText);
    if (alertButton === undefined) throw new Error(`No alert button "${buttonText}"`);
    await act(async () => alertButton.onPress?.());
  };
  return { alertSpy, pressAlertButton };
}

/** Makes every kv-store write throw, like a full disk. */
function makeSettingsWritesFail() {
  jest.spyOn(keyValueStoreModuleMock.Storage, 'setItemSync').mockImplementation(() => {
    throw new Error('disk full');
  });
}

/** Note: renderWithTheme saves the forced scheme as the themePreference. */
function renderSettingsScreen(colorScheme: 'light' | 'dark' = 'light') {
  return renderWithTheme(<SettingsScreen />, colorScheme);
}

beforeEach(() => {
  jest.restoreAllMocks();
  pinDateOnly(PINNED_NOW);
  syncNowMock.mockReset().mockResolvedValue('synced');
  wipeDeviceMock.mockReset().mockResolvedValue(undefined);
  requestReauthenticationMock.mockReset();
  jest
    .mocked(useRosterSync)
    .mockReturnValue({ syncNow: syncNowMock } as unknown as RosterSyncController);
  resetSessionStoreForTests();
  hydrateAppSettingsFromStorage();
  sessionStore.setState(ACTIVATED_SESSION);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('SettingsScreen groups', () => {
  it.each(COLOR_SCHEMES)('renders every group from the store in %s', async (colorScheme) => {
    await renderSettingsScreen(colorScheme);
    expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen();
    for (const groupTitle of ['Registration', 'Sync', 'Preferences', 'About']) {
      expect(screen.getByRole('header', { name: groupTitle })).toBeOnTheScreen();
    }
    expect(screen.getByRole('button', { name: 'Deactivate this device' })).toBeOnTheScreen();
  });

  it('shows the registration details with a shortened scanner ID', async () => {
    await renderSettingsScreen();
    expect(
      screen.getByRole('text', { name: 'Registered club, Pine Ridge Club' }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: 'Scanner ID, 0f1e2d3c' })).toBeOnTheScreen();
    expect(screen.queryByText(SCANNER_UUID)).toBeNull();
    expect(screen.getByRole('text', { name: 'Device status, Active' })).toBeOnTheScreen();
  });

  it('shows the sync status rows', async () => {
    await renderSettingsScreen();
    expect(screen.getByRole('text', { name: 'Roster, Synced 09:40' })).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: /^Valid until, / })).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: 'Connection, Online' })).toBeOnTheScreen();
  });

  it('shows a never-synced, offline device', async () => {
    sessionStore.setState({
      clubName: undefined,
      isOnline: false,
      rosterSyncStatus: { state: 'idle' },
    });
    await renderSettingsScreen();
    expect(screen.getByRole('text', { name: 'Registered club, Not synced yet' })).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: 'Roster, Not synced yet' })).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: 'Valid until, No roster' })).toBeOnTheScreen();
    expect(screen.getByRole('text', { name: 'Connection, Offline' })).toBeOnTheScreen();
  });

  it('shows a neutral connection state, never Online, before the network state is known', async () => {
    sessionStore.setState({ isOnline: 'unknown' });
    await renderSettingsScreen();
    expect(screen.getByRole('text', { name: 'Connection, Checking…' })).toBeOnTheScreen();
    expect(screen.queryByText('Online')).toBeNull();
    expect(screen.queryByText('Offline')).toBeNull();
  });

  it('shows the app version with the native build number, and the privacy note', async () => {
    await renderSettingsScreen();
    expect(screen.getByRole('text', { name: 'Version, 1.2.3 (45)' })).toBeOnTheScreen();
    expect(screen.getByText(PRIVACY_NOTE)).toBeOnTheScreen();
  });

  it('shows no pending-upload UI', async () => {
    await renderSettingsScreen();
    expect(screen.queryByText(/pending|upload/i)).toBeNull();
  });
});

describe('Sync now', () => {
  it('runs a manual sync and shows it as busy until it finishes', async () => {
    const syncAnswer = createDeferred<SyncOutcome>();
    syncNowMock.mockReturnValue(syncAnswer.promise);
    await renderSettingsScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Sync now' }));
    expect(syncNowMock).toHaveBeenCalledTimes(1);
    expect(syncNowMock).toHaveBeenCalledWith('manual');
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeBusy();

    await act(async () => syncAnswer.resolve('synced'));
    expect(screen.getByRole('button', { name: 'Sync now' })).not.toBeBusy();
  });

  it('shows as busy while any sync is running', async () => {
    sessionStore.setState({ rosterSyncStatus: { state: 'syncing' } });
    await renderSettingsScreen();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeBusy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['NetworkError', 'Couldn’t reach Trail Monitor Tags. Check the connection and try again.'],
    ['ContractError', 'The server sent an unexpected reply. Try again later.'],
    ['DatabaseWipedError', 'Sync didn’t finish. Try again.'],
  ])('explains a failed sync (%s)', async (lastErrorKind, expectedMessage) => {
    await renderSettingsScreen();
    expect(screen.queryByRole('alert')).toBeNull();

    await act(async () =>
      getSessionState().updateRosterSyncStatus({ state: 'error', lastErrorKind }),
    );
    expect(screen.getByRole('alert', { name: expectedMessage })).toBeOnTheScreen();
  });
});

describe('Preferences', () => {
  it.each([
    ['Scan sounds', 'soundEnabled', true],
    ['Vibration', 'hapticsEnabled', true],
    ['Keep screen awake', 'keepAwakeEnabled', false],
  ] as const)('toggles and saves %s', async (switchLabel, settingName, defaultValue) => {
    await renderSettingsScreen();
    const isSwitchChecked = () =>
      screen.getByRole('switch', { name: switchLabel }).props.accessibilityState.checked;
    expect(isSwitchChecked()).toBe(defaultValue);

    await fireEvent.press(screen.getByRole('switch', { name: switchLabel }));
    expect(getSettings()[settingName]).toBe(!defaultValue);
    expect(getCurrentSettings()[settingName]).toBe(!defaultValue);
    expect(isSwitchChecked()).toBe(!defaultValue);
  });

  it('keeps the saved value and shows a brief error when saving fails', async () => {
    jest.useFakeTimers();
    await renderSettingsScreen();
    makeSettingsWritesFail();

    await fireEvent.press(screen.getByRole('switch', { name: 'Scan sounds' }));
    expect(screen.getByRole('switch', { name: 'Scan sounds' })).toBeChecked();
    expect(useAppSettings.getState().soundEnabled).toBe(true);
    expect(screen.getByRole('alert', { name: PREFERENCE_SAVE_FAILED_MESSAGE })).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_SAVE_FAILED_MESSAGE_DURATION_MILLISECONDS);
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears the save error after the next successful save', async () => {
    await renderSettingsScreen();
    const setItemSpy = jest
      .spyOn(keyValueStoreModuleMock.Storage, 'setItemSync')
      .mockImplementationOnce(() => {
        throw new Error('disk full');
      });
    await fireEvent.press(screen.getByRole('switch', { name: 'Vibration' }));
    expect(screen.getByRole('alert', { name: PREFERENCE_SAVE_FAILED_MESSAGE })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('switch', { name: 'Vibration' }));
    expect(setItemSpy).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Vibration' })).not.toBeChecked();
  });

  it.each([
    ['Light', 'light'],
    ['Dark', 'dark'],
    ['System', 'system'],
  ] as const)(
    'picks the %s appearance from the inline rows',
    async (optionLabel, themePreference) => {
      await renderSettingsScreen(themePreference === 'light' ? 'dark' : 'light');
      const alertSpy = jest.spyOn(Alert, 'alert');

      await fireEvent.press(screen.getByRole('radio', { name: optionLabel }));

      expect(alertSpy).not.toHaveBeenCalled();
      expect(getSettings().themePreference).toBe(themePreference);
      expect(screen.getByRole('radio', { name: optionLabel })).toBeSelected();
      for (const otherOption of screen.getAllByRole('radio')) {
        if (otherOption.props.accessibilityLabel !== optionLabel) {
          expect(otherOption).not.toBeSelected();
        }
      }
    },
  );

  it('shows System, Light and Dark as three radio rows with the stored one selected', async () => {
    await renderSettingsScreen('dark');

    const appearanceOptions = screen.getAllByRole('radio');
    expect(appearanceOptions.map((option) => option.props.accessibilityLabel)).toEqual([
      'System',
      'Light',
      'Dark',
    ]);
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'System' })).not.toBeSelected();
    expect(screen.queryByRole('button', { name: /^Appearance/ })).toBeNull();
  });

  it('does not change the appearance when saving it fails', async () => {
    await renderSettingsScreen('light');
    makeSettingsWritesFail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(useAppSettings.getState().themePreference).toBe('light');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'Dark' })).not.toBeSelected();
    expect(screen.getByRole('alert', { name: PREFERENCE_SAVE_FAILED_MESSAGE })).toBeOnTheScreen();
  });
});

describe('Deactivate this device', () => {
  async function openDeactivationDialog() {
    const alertHelpers = spyOnAlert();
    await renderSettingsScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Deactivate this device' }));
    return alertHelpers;
  }

  it('asks for confirmation with the warning', async () => {
    const { alertSpy } = await openDeactivationDialog();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.lastCall?.[0]).toBe(DEACTIVATION_CONFIRM_TITLE);
    expect(alertSpy.mock.lastCall?.[1]).toBe(DEACTIVATION_WARNING);
    expect(DEACTIVATION_WARNING).toBe(
      'This removes the roster and today’s history from this phone. The device stays registered until a platform admin revokes it.',
    );
    expect(requestReauthenticationMock).not.toHaveBeenCalled();
  });

  it('does nothing when cancelled', async () => {
    const { pressAlertButton } = await openDeactivationDialog();
    await pressAlertButton('Cancel');
    expect(requestReauthenticationMock).not.toHaveBeenCalled();
    expect(wipeDeviceMock).not.toHaveBeenCalled();
  });

  it('does not wipe when re-authentication fails, and says the device is still active', async () => {
    requestReauthenticationMock.mockResolvedValue(false);
    const { pressAlertButton } = await openDeactivationDialog();
    await pressAlertButton('Deactivate');
    expect(requestReauthenticationMock).toHaveBeenCalledWith(DEACTIVATION_REAUTHENTICATION_REASON);
    expect(wipeDeviceMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('alert', { name: DEACTIVATION_NOT_CONFIRMED_MESSAGE }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Deactivate this device' })).not.toBeBusy();
  });

  it('shows the not-confirmed message above the button and scrolls it into view', async () => {
    // The ScrollView mock's scrollToEnd is a shared jest.fn, so clear calls from earlier tests.
    const scrollToEndSpy = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockClear();
    requestReauthenticationMock.mockResolvedValue(false);
    const { pressAlertButton } = await openDeactivationDialog();
    expect(scrollToEndSpy).not.toHaveBeenCalled();
    await pressAlertButton('Deactivate');

    expect(scrollToEndSpy).toHaveBeenCalledTimes(1);
    expect(scrollToEndSpy).toHaveBeenCalledWith({ animated: true });
    const deactivateSection = screen.getByTestId(DEACTIVATION_ERROR_MESSAGE_TEST_ID).parent;
    const deactivateSectionChildren = deactivateSection?.children ?? [];
    const messageIndex = deactivateSectionChildren.indexOf(
      screen.getByTestId(DEACTIVATION_ERROR_MESSAGE_TEST_ID),
    );
    const buttonIndex = deactivateSectionChildren.indexOf(
      screen.getByRole('button', { name: 'Deactivate this device' }),
    );
    expect(messageIndex).toBeGreaterThanOrEqual(0);
    expect(messageIndex).toBeLessThan(buttonIndex);
  });

  it('wipes as deactivated exactly once after re-authentication', async () => {
    requestReauthenticationMock.mockResolvedValue(true);
    const { pressAlertButton } = await openDeactivationDialog();
    await pressAlertButton('Deactivate');
    expect(requestReauthenticationMock).toHaveBeenCalledTimes(1);
    expect(wipeDeviceMock).toHaveBeenCalledTimes(1);
    expect(wipeDeviceMock).toHaveBeenCalledWith('deactivated');
  });

  it('shows the button as busy while deactivating', async () => {
    const reauthenticationAnswer = createDeferred<boolean>();
    requestReauthenticationMock.mockReturnValue(reauthenticationAnswer.promise);
    const { pressAlertButton } = await openDeactivationDialog();
    await pressAlertButton('Deactivate');
    expect(screen.getByRole('button', { name: 'Deactivate this device' })).toBeBusy();
    await act(async () => reauthenticationAnswer.resolve(false));
    expect(screen.getByRole('button', { name: 'Deactivate this device' })).not.toBeBusy();
  });

  it('swallows a failed wipe (the session is signed out regardless)', async () => {
    requestReauthenticationMock.mockResolvedValue(true);
    wipeDeviceMock.mockRejectedValue(new Error('delete failed'));
    const { pressAlertButton } = await openDeactivationDialog();
    await pressAlertButton('Deactivate');
    expect(wipeDeviceMock).toHaveBeenCalledTimes(1);
  });
});

describe('accessibility', () => {
  it('labels every control with a role', async () => {
    await renderSettingsScreen();
    const switchNames = screen
      .getAllByRole('switch')
      .map((switchRow) => switchRow.props.accessibilityLabel);
    expect(switchNames).toEqual(['Scan sounds', 'Vibration', 'Keep screen awake']);
    for (const buttonName of ['Sync now', 'Deactivate this device']) {
      expect(screen.getByRole('button', { name: buttonName })).toBeOnTheScreen();
    }
    expect(screen.getByRole('radio', { name: 'Light' })).toBeSelected();
    expect(
      within(screen.getByRole('button', { name: 'Deactivate this device' })).getByText(
        'Deactivate this device',
      ),
    ).toBeOnTheScreen();
  });
});
