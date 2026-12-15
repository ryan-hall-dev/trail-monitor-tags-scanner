// Device-owner authentication (Face ID / Touch ID with passcode fallback) and the device-passcode
// check (plan Decisions "Lock"). requestReauthentication() is the ONE entry point used by the lock
// screen, history → ICE and deactivation.
//
// Demo code is loaded ONLY through the inline require in getDeviceAuthenticator(): Expo inlines
// EXPO_PUBLIC_DEMO_MODE at build time, so in production the branch folds away and the fake never
// enters the bundle. Never import ./fake at top level.
import * as LocalAuthentication from 'expo-local-authentication';

import { logger } from '../logging/logger';
import { getSessionState } from './sessionStore';

export interface DeviceAuthenticator {
  /** False when the device has no passcode (SecurityLevel.NONE): nothing can protect the app. */
  isDevicePasscodeSet(): Promise<boolean>;
  /** Shows the system prompt. A failed or cancelled prompt resolves (never rejects). */
  authenticate(promptReason: string): Promise<AuthenticationOutcome>;
}

export type AuthenticationOutcome =
  | { isAuthenticated: true }
  | { isAuthenticated: false; failureKind: LocalAuthentication.LocalAuthenticationError };

// Failures that mean the device has no passcode or biometrics to authenticate with.
const NO_PASSCODE_FAILURE_KINDS: readonly LocalAuthentication.LocalAuthenticationError[] = [
  'passcode_not_set',
  'not_enrolled',
];

export const localDeviceAuthenticator: DeviceAuthenticator = {
  async isDevicePasscodeSet() {
    const enrolledSecurityLevel = await LocalAuthentication.getEnrolledLevelAsync();
    return enrolledSecurityLevel !== LocalAuthentication.SecurityLevel.NONE;
  },
  async authenticate(promptReason) {
    // disableDeviceFallback: false keeps the passcode as a fallback when Face ID fails or is off.
    const authenticationResult = await LocalAuthentication.authenticateAsync({
      promptMessage: promptReason,
      disableDeviceFallback: false,
    });
    if (authenticationResult.success) return { isAuthenticated: true };
    return { isAuthenticated: false, failureKind: authenticationResult.error };
  },
};

export function getDeviceAuthenticator(): DeviceAuthenticator {
  if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') {
    type FakeDeviceAuthenticatorModule = typeof import('./fake/FakeDeviceAuthenticator');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fakeModule = require('./fake/FakeDeviceAuthenticator') as FakeDeviceAuthenticatorModule;
    return fakeModule.fakeDeviceAuthenticator;
  }
  return localDeviceAuthenticator;
}

/**
 * Re-checks whether the device has a passcode and stores the answer (isPasscodeSet). Call at
 * startup (initializeDeviceSession does) and on every return to the foreground, because the
 * passcode can be removed in Settings while the app is in the background.
 */
export async function refreshDevicePasscodeStatus(): Promise<boolean> {
  const isPasscodeSet = await getDeviceAuthenticator().isDevicePasscodeSet();
  getSessionState().setPasscodeSet(isPasscodeSet);
  return isPasscodeSet;
}

let inFlightReauthentication: Promise<boolean> | null = null;

async function runReauthentication(promptReason: string): Promise<boolean> {
  const sessionState = getSessionState();
  sessionState.setAuthenticationPromptInProgress(true);
  try {
    const outcome = await getDeviceAuthenticator().authenticate(promptReason);
    if (outcome.isAuthenticated) return true;
    logger.info('session.reauthentication_failed', { failureKind: outcome.failureKind });
    if (NO_PASSCODE_FAILURE_KINDS.includes(outcome.failureKind)) {
      await refreshDevicePasscodeStatus();
    }
    return false;
  } catch (authenticationError) {
    // A native failure is treated as "not authenticated": fail closed, never unlock.
    logger.error('session.reauthentication_error', { error: authenticationError });
    return false;
  } finally {
    getSessionState().setAuthenticationPromptInProgress(false);
  }
}

/**
 * Shows the device-owner prompt and resolves true only when it succeeded. While the prompt is up,
 * isAuthenticationPromptInProgress is true so the lock controller and privacy cover ignore the
 * `inactive` it causes. A call made while a prompt is already showing gets the same promise (one
 * prompt, one answer), whatever its reason text.
 */
export function requestReauthentication(promptReason: string): Promise<boolean> {
  inFlightReauthentication ??= runReauthentication(promptReason).finally(() => {
    inFlightReauthentication = null;
  });
  return inFlightReauthentication;
}
