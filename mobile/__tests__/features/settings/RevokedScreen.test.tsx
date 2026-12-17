import { fireEvent, screen } from '@testing-library/react-native';

import { RevokedScreen } from '../../../src/features/settings/RevokedScreen';
import { acknowledgeRevokedNotice } from '../../../src/session/deviceSession';
import { resetSessionStoreForTests, sessionStore } from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

jest.mock('../../../src/session/deviceSession', () => ({
  acknowledgeRevokedNotice: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionStoreForTests();
  hydrateAppSettingsFromStorage();
});

describe('RevokedScreen', () => {
  it.each(COLOR_SCHEMES)('explains the revocation in %s', async (colorScheme) => {
    await renderWithTheme(<RevokedScreen />, colorScheme);
    expect(screen.getByRole('header', { name: 'Access revoked' })).toBeOnTheScreen();
    expect(
      screen.getByText(
        'This device’s access was removed by your platform admin. Local data has been deleted.',
      ),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Ask your platform admin for a new activation code.'),
    ).toBeOnTheScreen();
    expect(screen.getByRole('image', { name: 'Trail Monitor Tags' })).toBeOnTheScreen();
  });

  it('moves on to a new activation when the user taps Enter new activation code', async () => {
    await renderWithTheme(<RevokedScreen />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'Enter new activation code' }));
    expect(acknowledgeRevokedNotice).toHaveBeenCalledTimes(1);
  });

  it('shows no club name or scanner ID even if the store still had them', async () => {
    sessionStore.setState({
      activationState: 'revoked',
      clubName: 'Pine Ridge Club',
      scannerUuid: 'abcdef12-3456-7890-abcd-ef1234567890',
    });
    await renderWithTheme(<RevokedScreen />, 'light');
    expect(screen.queryByText(/Pine Ridge Club/)).toBeNull();
    expect(screen.queryByText(/abcdef12/)).toBeNull();
  });
});
