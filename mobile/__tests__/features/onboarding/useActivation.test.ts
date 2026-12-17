import { act, renderHook } from '@testing-library/react-native';

import { getSharedApiClient } from '../../../src/api/createApiClient';
import { ActivationCodeRejectedError } from '../../../src/api/errors';
import { useActivation } from '../../../src/features/onboarding/useActivation';
import { activateDevice } from '../../../src/session/deviceSession';

jest.mock('../../../src/api/createApiClient', () => ({ getSharedApiClient: jest.fn() }));
jest.mock('../../../src/session/deviceSession', () => ({
  ...jest.requireActual('../../../src/session/deviceSession'),
  activateDevice: jest.fn(),
}));

const activateDeviceMock = jest.mocked(activateDevice);
const sharedApiClient = { marker: 'shared-api-client' };

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getSharedApiClient).mockReturnValue(sharedApiClient as never);
  activateDeviceMock.mockResolvedValue(undefined);
});

describe('useActivation', () => {
  it('starts empty and not submittable', async () => {
    const { result } = await renderHook(() => useActivation());
    expect(result.current).toMatchObject({
      activationCode: '',
      canSubmit: false,
      isSubmitting: false,
      errorMessage: undefined,
    });
    await act(async () => {
      expect(await result.current.submitActivation()).toBe(false);
    });
    expect(activateDeviceMock).not.toHaveBeenCalled();
  });

  it('normalises the typed code and passes it with the shared client', async () => {
    const { result } = await renderHook(() => useActivation());
    await act(async () => result.current.updateActivationCode('\tab-12 '));
    expect(result.current.activationCode).toBe('AB-12');
    expect(result.current.canSubmit).toBe(true);

    let didActivate = false;
    await act(async () => {
      didActivate = await result.current.submitActivation();
    });
    expect(didActivate).toBe(true);
    expect(activateDeviceMock).toHaveBeenCalledWith('AB-12', sharedApiClient);
  });

  it('turns a failure into a message and allows another attempt', async () => {
    activateDeviceMock.mockRejectedValueOnce(new ActivationCodeRejectedError(422));
    const { result } = await renderHook(() => useActivation());
    await act(async () => result.current.updateActivationCode('AB-12'));
    await act(async () => {
      expect(await result.current.submitActivation()).toBe(false);
    });
    expect(result.current.errorMessage).toBe(
      'That code isn’t valid, has expired or was already used. Ask your platform admin for a new one.',
    );
    expect(result.current.canSubmit).toBe(true);

    await act(async () => {
      expect(await result.current.submitActivation()).toBe(true);
    });
    expect(result.current.errorMessage).toBeUndefined();
  });
});
