// The activation code screen with the real activateDevice(), a stub ApiClient behind the mocked
// getSharedApiClient(), and the Jest storage fakes. Activation codes here are synthetic.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import ActivateScreen from '../../../app/(onboarding)/activate';
import type { ApiClient, DeviceActivation } from '../../../src/api/ApiClient';
import { getSharedApiClient } from '../../../src/api/createApiClient';
import {
  ActivationRateLimitedError,
  ActivationCodeRejectedError,
  ContractError,
  NetworkError,
} from '../../../src/api/errors';
import {
  registerDeviceWipeListener,
  resetDeviceSessionForTests,
} from '../../../src/session/deviceSession';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import * as databaseModule from '../../../src/storage/database';
import { loadDeviceCredentials } from '../../../src/storage/secureCredentials';
import { SEMANTIC_COLORS, TYPOGRAPHY } from '../../../src/theme/tokens';
import { secureStoreMock } from '../../../test-support/secureStoreMock';
import { COLOR_SCHEMES, renderWithTheme } from '../../components/renderWithTheme';

const mockRouter = { replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-device', () => ({ __esModule: true, deviceName: 'Marshal iPhone' }));
jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));

const getSharedApiClientMock = jest.mocked(getSharedApiClient);

const SYNTHETIC_ACTIVATION_CODE = 'TEST-CODE-1';
const SYNTHETIC_DEVICE_ACTIVATION: DeviceActivation = {
  scannerUuid: '00000000-0000-4000-8000-0000000000aa',
  authenticationToken: 'synthetic-device-credential',
};

function createStubApiClient(): ApiClient & { activateDevice: jest.Mock } {
  return {
    activateDevice: jest.fn(async () => ({ ...SYNTHETIC_DEVICE_ACTIVATION })),
    lookupTag: jest.fn(async () => {
      throw new Error('not used');
    }),
    downloadRoster: jest.fn(async () => {
      throw new Error('not used');
    }),
    reportTag: jest.fn(async () => {
      throw new Error('not used');
    }),
  };
}

let stubApiClient: ReturnType<typeof createStubApiClient>;

async function renderActivateScreen() {
  return renderWithTheme(<ActivateScreen />, 'light');
}

function getCodeField() {
  return screen.getByLabelText('Activation code');
}

function getActivateButton() {
  return screen.getByRole('button', { name: 'Activate' });
}

async function typeCodeAndSubmit(typedCode: string): Promise<void> {
  await fireEvent.changeText(getCodeField(), typedCode);
  await fireEvent.press(getActivateButton());
}

beforeEach(() => {
  jest.clearAllMocks();
  hydrateAppSettingsFromStorage();
  resetSessionStoreForTests();
  resetDeviceSessionForTests();
  sessionStore.setState({ activationState: 'not_activated' });
  stubApiClient = createStubApiClient();
  getSharedApiClientMock.mockReturnValue(stubApiClient);
});

describe('Activate screen', () => {
  it.each(COLOR_SCHEMES)(
    'renders the code field and a disabled Activate button in %s',
    async (scheme) => {
      await renderWithTheme(<ActivateScreen />, scheme);
      expect(screen.getByRole('header', { name: 'Activate this device' })).toBeOnTheScreen();
      expect(getCodeField()).toHaveProp('autoCapitalize', 'characters');
      expect(getCodeField()).toHaveProp('autoCorrect', false);
      expect(getCodeField()).toHaveProp('textContentType', 'oneTimeCode');
      expect(getActivateButton()).toBeDisabled();
    },
  );

  it.each(COLOR_SCHEMES)(
    'shows a muted, regular-weight placeholder, then the code in strong text, in %s',
    async (scheme) => {
      await renderWithTheme(<ActivateScreen />, scheme);
      expect(getCodeField()).toHaveProp('placeholder', 'Activation code');
      expect(getCodeField()).toHaveProp(
        'placeholderTextColor',
        SEMANTIC_COLORS[scheme].textSecondary,
      );
      expect(getCodeField()).toHaveStyle({ fontWeight: TYPOGRAPHY.body.fontWeight });

      await fireEvent.changeText(getCodeField(), SYNTHETIC_ACTIVATION_CODE);
      expect(getCodeField()).toHaveStyle({
        color: SEMANTIC_COLORS[scheme].textPrimary,
        fontWeight: TYPOGRAPHY.bodyStrong.fontWeight,
      });
    },
  );

  it('keeps Activate disabled for a whitespace-only code', async () => {
    await renderActivateScreen();
    await fireEvent.changeText(getCodeField(), '   ');
    expect(getActivateButton()).toBeDisabled();
    await fireEvent.press(getActivateButton());
    expect(stubApiClient.activateDevice).not.toHaveBeenCalled();
  });

  it('trims and uppercases the code as typed or pasted', async () => {
    await renderActivateScreen();
    await fireEvent.changeText(getCodeField(), '  test-code-1 \n');
    expect(getCodeField()).toHaveProp('value', SYNTHETIC_ACTIVATION_CODE);
  });

  it('activates with the normalised code and moves to the confirmation step', async () => {
    await renderActivateScreen();
    await typeCodeAndSubmit(' test-code-1 ');

    expect(stubApiClient.activateDevice).toHaveBeenCalledTimes(1);
    expect(stubApiClient.activateDevice.mock.calls[0][0]).toMatchObject({
      activationCode: SYNTHETIC_ACTIVATION_CODE,
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/activated');
    expect(getSessionState()).toMatchObject({
      activationState: 'activated',
      isOnboardingInProgress: true,
    });
  });

  it('submits from the keyboard return key', async () => {
    await renderActivateScreen();
    await fireEvent.changeText(getCodeField(), SYNTHETIC_ACTIVATION_CODE);
    await fireEvent(getCodeField(), 'submitEditing');
    expect(stubApiClient.activateDevice).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'rejected',
      new ActivationCodeRejectedError(422),
      'That code isn’t valid, has expired or was already used. Ask your platform admin for a new one.',
    ],
    [
      'throttled',
      new ActivationRateLimitedError(429),
      'Too many tries. Wait a minute and try again.',
    ],
    [
      'timed-out',
      new NetworkError('activate', 'timeout'),
      'Couldn’t reach the server. Check your connection and try again. If this keeps failing, ask for a new code.',
    ],
    [
      'unreachable (non-JSON 404)',
      new ContractError('activate', 'unexpected_status', { httpStatus: 404 }),
      'Couldn’t reach the server. Check your connection and try again.',
    ],
  ])('shows the %s message, keeps the code and stays here', async (_kind, apiError, message) => {
    stubApiClient.activateDevice.mockRejectedValue(apiError);
    await renderActivateScreen();
    await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);

    expect(screen.getByRole('alert')).toHaveAccessibleName(message);
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(getCodeField()).toHaveProp('value', SYNTHETIC_ACTIVATION_CODE);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(getSessionState().activationState).toBe('not_activated');
  });

  it('never wipes or stores anything when the code is rejected', async () => {
    stubApiClient.activateDevice.mockRejectedValue(new ActivationCodeRejectedError(401));
    const deleteDatabaseAndKeySpy = jest.spyOn(databaseModule, 'deleteDatabaseAndKey');
    const wipeListener = jest.fn();
    registerDeviceWipeListener(wipeListener);
    await renderActivateScreen();
    await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);

    expect(deleteDatabaseAndKeySpy).not.toHaveBeenCalled();
    expect(wipeListener).not.toHaveBeenCalled();
    expect(await loadDeviceCredentials()).toBeNull();
    expect(secureStoreMock.listStorageKeys()).toEqual([]);
    deleteDatabaseAndKeySpy.mockRestore();
  });

  it('shows the server message, not a crash, when the API base URL is missing', async () => {
    getSharedApiClientMock.mockImplementation(() => {
      throw new Error('EXPO_PUBLIC_API_BASE_URL is not set. Set it to https://example.test');
    });
    await renderActivateScreen();
    await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);

    expect(
      screen.getByText('Couldn’t reach the server. Check your connection and try again.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/EXPO_PUBLIC_API_BASE_URL|example\.test/)).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('announces the error to VoiceOver on iOS, once per new message', async () => {
    const originalPlatformOs = Platform.OS;
    Platform.OS = 'ios';
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    try {
      stubApiClient.activateDevice.mockRejectedValueOnce(new ActivationCodeRejectedError(422));
      stubApiClient.activateDevice.mockRejectedValueOnce(new ActivationRateLimitedError(429));
      await renderActivateScreen();
      expect(announceSpy).not.toHaveBeenCalled();

      await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);
      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenLastCalledWith(
        'That code isn’t valid, has expired or was already used. Ask your platform admin for a new one.',
      );

      await typeCodeAndSubmit('TEST-CODE-2');
      expect(announceSpy).toHaveBeenCalledTimes(2);
      expect(announceSpy).toHaveBeenLastCalledWith('Too many tries. Wait a minute and try again.');
    } finally {
      announceSpy.mockRestore();
      Platform.OS = originalPlatformOs;
    }
  });

  it('shows a visible Activation code label that screen readers skip (the field has it)', async () => {
    await renderActivateScreen();
    const visibleLabel = screen.getByText('Activation code', { includeHiddenElements: true });
    expect(visibleLabel).toBeOnTheScreen();
    expect(visibleLabel).not.toBeVisible();
    expect(screen.queryByText('Activation code')).toBeNull();
  });

  it('clears the error when the code is edited', async () => {
    stubApiClient.activateDevice.mockRejectedValue(new ActivationCodeRejectedError(404));
    await renderActivateScreen();
    await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);
    expect(screen.getByRole('alert')).toBeOnTheScreen();

    await fireEvent.changeText(getCodeField(), 'TEST-CODE-2');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows loading and ignores a second submit while activating', async () => {
    let resolveActivation: (deviceActivation: DeviceActivation) => void = () => undefined;
    stubApiClient.activateDevice.mockImplementation(
      () =>
        new Promise<DeviceActivation>((resolve) => {
          resolveActivation = resolve;
        }),
    );
    await renderActivateScreen();
    await typeCodeAndSubmit(SYNTHETIC_ACTIVATION_CODE);

    expect(getActivateButton()).toBeBusy();
    expect(getActivateButton()).toBeDisabled();
    await fireEvent.press(getActivateButton());
    await fireEvent(getCodeField(), 'submitEditing');
    expect(stubApiClient.activateDevice).toHaveBeenCalledTimes(1);

    await act(async () => resolveActivation({ ...SYNTHETIC_DEVICE_ACTIVATION }));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it('offers to continue setup when the device is already activated', async () => {
    sessionStore.setState({ activationState: 'activated', isOnboardingInProgress: true });
    await renderActivateScreen();

    expect(screen.getByRole('header', { name: 'Finish setup' })).toBeOnTheScreen();
    expect(screen.queryByLabelText('Activation code')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Continue setup' }));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(onboarding)/activated');
    expect(stubApiClient.activateDevice).not.toHaveBeenCalled();
  });
});
