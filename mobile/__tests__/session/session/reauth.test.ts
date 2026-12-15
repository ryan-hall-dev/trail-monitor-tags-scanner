import * as LocalAuthentication from 'expo-local-authentication';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { localAuthenticationMock } from '../../../test-support/localAuthenticationMock';
import {
  fakeDeviceAuthenticator,
  resetFakeDeviceAuthenticatorScenario,
  updateFakeDeviceAuthenticatorScenario,
} from '../../../src/session/fake/FakeDeviceAuthenticator';
import {
  getDeviceAuthenticator,
  localDeviceAuthenticator,
  refreshDevicePasscodeStatus,
  requestReauthentication,
} from '../../../src/session/reauth';
import { getSessionState, resetSessionStoreForTests } from '../../../src/session/sessionStore';

const { SecurityLevel } = localAuthenticationMock;

// Set and delete in place: Expo's babel transform reads EXPO_PUBLIC_* through the original object.
const originalDemoMode = process.env.EXPO_PUBLIC_DEMO_MODE;

function restoreDemoMode(): void {
  if (originalDemoMode === undefined) {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
  } else {
    process.env.EXPO_PUBLIC_DEMO_MODE = originalDemoMode;
  }
}

function createDeferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe('reauth', () => {
  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    resetSessionStoreForTests();
    resetFakeDeviceAuthenticatorScenario();
  });

  afterEach(() => {
    restoreDemoMode();
    jest.restoreAllMocks();
  });

  describe('refreshDevicePasscodeStatus', () => {
    it.each([
      [SecurityLevel.NONE, false],
      [SecurityLevel.SECRET, true],
      [SecurityLevel.BIOMETRIC_WEAK, true],
      [SecurityLevel.BIOMETRIC_STRONG, true],
    ])('enrolled level %p → passcode set %p, stored in the session', async (level, expected) => {
      localAuthenticationMock.set({ enrolledLevel: level });

      await expect(refreshDevicePasscodeStatus()).resolves.toBe(expected);
      expect(getSessionState().isPasscodeSet).toBe(expected);
    });
  });

  describe('requestReauthentication', () => {
    it('resolves true on success and allows the passcode fallback', async () => {
      await expect(requestReauthentication('Unlock Trail Monitor Tags')).resolves.toBe(true);

      expect(localAuthenticationMock.getAuthenticateAsyncCalls()).toEqual([
        { promptMessage: 'Unlock Trail Monitor Tags', disableDeviceFallback: false },
      ]);
      expect(getSessionState().isAuthenticationPromptInProgress).toBe(false);
    });

    it.each(['user_cancel', 'authentication_failed', 'lockout', 'system_cancel'] as const)(
      'resolves false on %s and keeps the passcode status',
      async (failureKind) => {
        getSessionState().setPasscodeSet(true);
        localAuthenticationMock.set({
          authenticationResults: [{ success: false, error: failureKind }],
        });

        await expect(requestReauthentication('Unlock')).resolves.toBe(false);
        expect(getSessionState().isPasscodeSet).toBe(true);
      },
    );

    it('resolves false when the passcode was removed and marks the passcode as not set', async () => {
      getSessionState().setPasscodeSet(true);
      localAuthenticationMock.set({
        enrolledLevel: SecurityLevel.NONE,
        authenticationResults: [{ success: false, error: 'passcode_not_set' }],
      });

      await expect(requestReauthentication('Unlock')).resolves.toBe(false);
      expect(getSessionState().isPasscodeSet).toBe(false);
    });

    it('fails closed when the native module throws', async () => {
      jest
        .spyOn(LocalAuthentication, 'authenticateAsync')
        .mockRejectedValue(new Error('native failure'));

      await expect(requestReauthentication('Unlock')).resolves.toBe(false);
      expect(getSessionState().isAuthenticationPromptInProgress).toBe(false);
    });

    it('flags the prompt as in progress only while it is showing', async () => {
      const promptResult = createDeferred<LocalAuthentication.LocalAuthenticationResult>();
      jest.spyOn(LocalAuthentication, 'authenticateAsync').mockReturnValue(promptResult.promise);

      const reauthentication = requestReauthentication('Unlock');
      await Promise.resolve();
      expect(getSessionState().isAuthenticationPromptInProgress).toBe(true);

      promptResult.resolve({ success: true });
      await expect(reauthentication).resolves.toBe(true);
      expect(getSessionState().isAuthenticationPromptInProgress).toBe(false);
    });

    it('shares one prompt between concurrent callers, then prompts again', async () => {
      const promptResult = createDeferred<LocalAuthentication.LocalAuthenticationResult>();
      const authenticateSpy = jest
        .spyOn(LocalAuthentication, 'authenticateAsync')
        .mockReturnValueOnce(promptResult.promise)
        .mockResolvedValueOnce({ success: false, error: 'user_cancel' });

      const lockReauthentication = requestReauthentication('Unlock');
      const historyReauthentication = requestReauthentication('Show emergency contact');
      expect(historyReauthentication).toBe(lockReauthentication);

      promptResult.resolve({ success: true });
      await expect(Promise.all([lockReauthentication, historyReauthentication])).resolves.toEqual([
        true,
        true,
      ]);
      expect(authenticateSpy).toHaveBeenCalledTimes(1);

      await expect(requestReauthentication('Deactivate')).resolves.toBe(false);
      expect(authenticateSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe('demo-gated fake authenticator', () => {
    it('uses the real authenticator unless EXPO_PUBLIC_DEMO_MODE is exactly "1"', () => {
      for (const demoModeValue of [undefined, '', '0', 'true', ' 1']) {
        if (demoModeValue === undefined) {
          delete process.env.EXPO_PUBLIC_DEMO_MODE;
        } else {
          process.env.EXPO_PUBLIC_DEMO_MODE = demoModeValue;
        }
        expect(getDeviceAuthenticator()).toBe(localDeviceAuthenticator);
      }
    });

    it('uses the fake in demo mode, without touching expo-local-authentication', async () => {
      process.env.EXPO_PUBLIC_DEMO_MODE = '1';
      const authenticateSpy = jest.spyOn(LocalAuthentication, 'authenticateAsync');
      const enrolledLevelSpy = jest.spyOn(LocalAuthentication, 'getEnrolledLevelAsync');

      expect(getDeviceAuthenticator()).toBe(fakeDeviceAuthenticator);
      await expect(requestReauthentication('Unlock')).resolves.toBe(true);

      updateFakeDeviceAuthenticatorScenario({
        isDevicePasscodeSet: false,
        nextAuthenticationOutcome: { isAuthenticated: false, failureKind: 'passcode_not_set' },
      });
      await expect(requestReauthentication('Unlock')).resolves.toBe(false);
      expect(getSessionState().isPasscodeSet).toBe(false);

      expect(authenticateSpy).not.toHaveBeenCalled();
      expect(enrolledLevelSpy).not.toHaveBeenCalled();
    });

    it('is only reachable through an inline require in reauth.ts', () => {
      const reauthSource = readFileSync(join(__dirname, '../../../src/session/reauth.ts'), 'utf8');

      expect(reauthSource).not.toMatch(/^import[^;]*\/fake\//m);
      expect(reauthSource).toMatch(
        /if \(process\.env\.EXPO_PUBLIC_DEMO_MODE === '1'\) \{[\s\S]*?require\('\.\/fake\/FakeDeviceAuthenticator'\)/,
      );
    });
  });
});
