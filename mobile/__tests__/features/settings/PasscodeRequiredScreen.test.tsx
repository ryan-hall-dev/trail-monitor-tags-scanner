import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import {
  OPEN_SETTINGS_FAILED_MESSAGE,
  PASSCODE_CHECK_FAILED_MESSAGE,
  PASSCODE_STILL_NOT_SET_MESSAGE,
  PasscodeRequiredScreen,
} from '../../../src/features/settings/PasscodeRequiredScreen';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { localAuthenticationMock } from '../../../test-support/localAuthenticationMock';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

const { SecurityLevel } = localAuthenticationMock;

beforeEach(() => {
  jest.restoreAllMocks();
  resetSessionStoreForTests();
  hydrateAppSettingsFromStorage();
  sessionStore.setState({ activationState: 'activated', isPasscodeSet: false });
});

describe('PasscodeRequiredScreen', () => {
  it.each(COLOR_SCHEMES)('explains why a passcode is needed in %s', async (colorScheme) => {
    await renderWithTheme(<PasscodeRequiredScreen />, colorScheme);
    expect(screen.getByRole('header', { name: 'Set a device passcode' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Trail Monitor Tags needs a device passcode to protect rider emergency details.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Open Settings' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'I’ve set a passcode' })).toBeOnTheScreen();
  });

  it('opens the device Settings app', async () => {
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await renderWithTheme(<PasscodeRequiredScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
  });

  it('says so when Settings cannot be opened', async () => {
    jest.spyOn(Linking, 'openSettings').mockRejectedValue(new Error('no settings'));
    await renderWithTheme(<PasscodeRequiredScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'Open Settings' }));
    expect(
      await screen.findByRole('alert', { name: OPEN_SETTINGS_FAILED_MESSAGE }),
    ).toBeOnTheScreen();
  });

  it('re-checks and stays with a message when there is still no passcode', async () => {
    localAuthenticationMock.set({ enrolledLevel: SecurityLevel.NONE });
    await renderWithTheme(<PasscodeRequiredScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'I’ve set a passcode' }));
    expect(getSessionState().isPasscodeSet).toBe(false);
    expect(
      await screen.findByRole('alert', { name: PASSCODE_STILL_NOT_SET_MESSAGE }),
    ).toBeOnTheScreen();
  });

  it('records the passcode once it is set (the gate then moves on)', async () => {
    localAuthenticationMock.set({ enrolledLevel: SecurityLevel.SECRET });
    await renderWithTheme(<PasscodeRequiredScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'I’ve set a passcode' }));
    expect(getSessionState().isPasscodeSet).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a retry message when the passcode check fails', async () => {
    const localAuthentication = jest.requireMock<{ getEnrolledLevelAsync: () => Promise<number> }>(
      'expo-local-authentication',
    );
    jest
      .spyOn(localAuthentication, 'getEnrolledLevelAsync')
      .mockRejectedValue(new Error('native failure'));
    await renderWithTheme(<PasscodeRequiredScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'I’ve set a passcode' }));
    expect(getSessionState().isPasscodeSet).toBe(false);
    expect(
      await screen.findByRole('alert', { name: PASSCODE_CHECK_FAILED_MESSAGE }),
    ).toBeOnTheScreen();
  });
});
