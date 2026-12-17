import { act, fireEvent, screen } from '@testing-library/react-native';

import ActivatedScreen from '../../../app/(onboarding)/activated';
import { FIRST_UNLOCK_PROMPT_REASON } from '../../../src/features/onboarding/useFirstUnlock';
import { unlockApp } from '../../../src/session/appLock';
import { resetSessionStoreForTests, sessionStore } from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

const mockRouter = { replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('../../../src/session/appLock', () => ({ unlockApp: jest.fn() }));

const unlockAppMock = jest.mocked(unlockApp);

beforeEach(() => {
  jest.clearAllMocks();
  hydrateAppSettingsFromStorage();
  resetSessionStoreForTests();
  sessionStore.setState({ activationState: 'activated', isOnboardingInProgress: true });
  unlockAppMock.mockResolvedValue(true);
});

function getUnlockButton() {
  return screen.getByTestId('first-unlock-button');
}

describe('Activated screen', () => {
  it.each(COLOR_SCHEMES)(
    'confirms the activation with a neutral club line in %s',
    async (scheme) => {
      await renderWithTheme(<ActivatedScreen />, scheme);
      expect(screen.getByRole('header', { name: 'Device activated' })).toBeOnTheScreen();
      expect(screen.getByText('Your club’s details download in the next step.')).toBeOnTheScreen();
      expect(screen.getByText(/Face ID, Touch ID or your device passcode/)).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: 'Unlock and continue' })).toBeOnTheScreen();
    },
  );

  it('shows the club name once it is known', async () => {
    sessionStore.setState({ clubName: 'Synthetic Valley Club' });
    await renderWithTheme(<ActivatedScreen />, 'light');
    expect(screen.getByText('Synthetic Valley Club')).toBeOnTheScreen();
    expect(screen.queryByText('Your club’s details download in the next step.')).toBeNull();
  });

  it('runs the first authentication through unlockApp and moves to the roster step', async () => {
    await renderWithTheme(<ActivatedScreen />, 'light');
    await fireEvent.press(getUnlockButton());

    expect(unlockAppMock).toHaveBeenCalledWith(FIRST_UNLOCK_PROMPT_REASON);
    expect(FIRST_UNLOCK_PROMPT_REASON).toBe('Unlock Trail Monitor Tags');
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/roster-ready');
  });

  it('shows a retry message when the authentication fails, and continues after a retry', async () => {
    unlockAppMock.mockResolvedValueOnce(false);
    await renderWithTheme(<ActivatedScreen />, 'light');
    await fireEvent.press(getUnlockButton());

    expect(screen.getByRole('alert')).toHaveAccessibleName(
      'Unlock didn’t work. Try again to continue.',
    );
    expect(mockRouter.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(unlockAppMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/roster-ready');
  });

  it('fails closed with a retry when unlockApp throws', async () => {
    unlockAppMock.mockRejectedValueOnce(new Error('App lock is not started'));
    await renderWithTheme(<ActivatedScreen />, 'light');
    await fireEvent.press(getUnlockButton());

    expect(screen.getByRole('alert')).toBeOnTheScreen();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('shows one prompt for repeated taps while it is up', async () => {
    let resolveUnlock: (isUnlocked: boolean) => void = () => undefined;
    unlockAppMock.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          resolveUnlock = resolve;
        }),
    );
    await renderWithTheme(<ActivatedScreen />, 'light');
    await fireEvent.press(getUnlockButton());
    expect(getUnlockButton()).toBeBusy();
    await fireEvent.press(getUnlockButton());
    expect(unlockAppMock).toHaveBeenCalledTimes(1);

    await act(async () => resolveUnlock(true));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });
});
