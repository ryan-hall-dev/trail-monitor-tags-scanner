import { act, render, renderHook, screen } from '@testing-library/react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Storage } from 'expo-sqlite/kv-store';
import { createHash } from 'node:crypto';

import { CAMERA_VIEW_TEST_ID, cameraMock } from '../../test-support/cameraMock';
import { keyValueStoreMock } from '../../test-support/keyValueStoreMock';
import { localAuthenticationMock } from '../../test-support/localAuthenticationMock';
import { secureStoreMock } from '../../test-support/secureStoreMock';

describe('expo-secure-store mock', () => {
  it('stores values with the keychainAccessible option they were written with', async () => {
    await SecureStore.setItemAsync('auth_token', 'value-1', {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });

    expect(await SecureStore.getItemAsync('auth_token')).toBe('value-1');
    expect(secureStoreMock.getStoredItem('auth_token')?.options.keychainAccessible).toBe(
      SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    );
    await SecureStore.deleteItemAsync('auth_token');
    expect(await SecureStore.getItemAsync('auth_token')).toBeNull();
  });

  it('rejects invalid keys and can fail the next operation', async () => {
    await expect(SecureStore.setItemAsync('bad key', 'v')).rejects.toThrow(/Invalid key/);
    secureStoreMock.failNextOperation(new Error('keychain locked'));
    await expect(SecureStore.getItemAsync('auth_token')).rejects.toThrow('keychain locked');
    expect(await SecureStore.getItemAsync('auth_token')).toBeNull();
  });

  it('starts each test empty', () => {
    expect(secureStoreMock.listStorageKeys()).toEqual([]);
  });
});

describe('expo-local-authentication mock', () => {
  it('defaults to enrolled Face ID that succeeds', async () => {
    expect(await LocalAuthentication.hasHardwareAsync()).toBe(true);
    expect(await LocalAuthentication.isEnrolledAsync()).toBe(true);
    expect(await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock' })).toEqual({
      success: true,
    });
    expect(localAuthenticationMock.getAuthenticateAsyncCalls()).toEqual([
      { promptMessage: 'Unlock' },
    ]);
  });

  it('returns configured results in order, repeating the last one', async () => {
    localAuthenticationMock.set({
      enrolledLevel: LocalAuthentication.SecurityLevel.NONE,
      authenticationResults: [{ success: false, error: 'user_cancel' }, { success: true }],
    });

    expect(await LocalAuthentication.getEnrolledLevelAsync()).toBe(
      LocalAuthentication.SecurityLevel.NONE,
    );
    expect((await LocalAuthentication.authenticateAsync()).success).toBe(false);
    expect((await LocalAuthentication.authenticateAsync()).success).toBe(true);
    expect((await LocalAuthentication.authenticateAsync()).success).toBe(true);
  });
});

describe('expo-crypto mock', () => {
  it('hashes with SHA-256 hex like Node', async () => {
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, 'abc');
    expect(digest).toBe(createHash('sha256').update('abc').digest('hex'));
  });

  it('returns random bytes of the requested length', () => {
    const randomBytes = Crypto.getRandomBytes(32);
    expect(randomBytes).toBeInstanceOf(Uint8Array);
    expect(randomBytes).toHaveLength(32);
  });
});

describe('expo-camera mock', () => {
  it('renders a CameraView and simulates a scanned barcode', async () => {
    const onBarcodeScanned = jest.fn();
    await render(<CameraView onBarcodeScanned={onBarcodeScanned} />);

    expect(screen.getByTestId(CAMERA_VIEW_TEST_ID)).toBeTruthy();
    await act(async () => cameraMock.simulateBarcodeScanned('payload'));
    expect(onBarcodeScanned).toHaveBeenCalledWith(expect.objectContaining({ data: 'payload' }));
  });

  it('reports the configured permission and updates it on request', async () => {
    cameraMock.setPermission({
      current: cameraMock.buildPermissionResponse('undetermined'),
      afterRequest: cameraMock.buildPermissionResponse('denied'),
    });
    const { result } = await renderHook(() => useCameraPermissions());
    expect(result.current[0]?.status).toBe('undetermined');

    await act(async () => {
      await result.current[1]();
    });
    expect(result.current[0]).toMatchObject({ status: 'denied', granted: false });
  });

  it('throws when no CameraView is rendered', () => {
    expect(() => cameraMock.simulateBarcodeScanned('payload')).toThrow(/no CameraView/);
  });
});

describe('expo-sqlite/kv-store mock', () => {
  it('stores strings and supports update functions', async () => {
    await Storage.setItemAsync('sound_enabled', 'true');
    Storage.setItemSync('scan_count', (previousValue) => String(Number(previousValue ?? '0') + 1));

    expect(await Storage.getItemAsync('sound_enabled')).toBe('true');
    expect(keyValueStoreMock.getAllItems()).toEqual({ sound_enabled: 'true', scan_count: '1' });
  });
});
