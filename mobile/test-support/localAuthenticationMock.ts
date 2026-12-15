// Configurable stand-in for expo-local-authentication, wired up in jest.setup.ts. Defaults describe
// a device with Face ID enrolled where every prompt succeeds.
import type {
  LocalAuthenticationOptions,
  LocalAuthenticationResult,
} from 'expo-local-authentication';

// Same values as the library's enums.
const AUTHENTICATION_TYPE = { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 } as const;
const SECURITY_LEVEL = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 } as const;

type AuthenticationTypeValue = (typeof AUTHENTICATION_TYPE)[keyof typeof AUTHENTICATION_TYPE];
type SecurityLevelValue = (typeof SECURITY_LEVEL)[keyof typeof SECURITY_LEVEL];

interface LocalAuthenticationMockState {
  hasHardware: boolean;
  isEnrolled: boolean;
  enrolledLevel: SecurityLevelValue;
  supportedAuthenticationTypes: AuthenticationTypeValue[];
  /** Results returned by successive authenticateAsync calls; the last one repeats. */
  authenticationResults: LocalAuthenticationResult[];
}

function createDefaultState(): LocalAuthenticationMockState {
  return {
    hasHardware: true,
    isEnrolled: true,
    enrolledLevel: SECURITY_LEVEL.BIOMETRIC_STRONG,
    supportedAuthenticationTypes: [AUTHENTICATION_TYPE.FACIAL_RECOGNITION],
    authenticationResults: [{ success: true }],
  };
}

let currentState = createDefaultState();
const authenticateAsyncCalls: LocalAuthenticationOptions[] = [];

function takeNextAuthenticationResult(): LocalAuthenticationResult {
  const [nextResult, ...remainingResults] = currentState.authenticationResults;
  if (nextResult === undefined) {
    throw new Error('localAuthenticationMock: authenticationResults must not be empty.');
  }
  if (remainingResults.length > 0) {
    currentState.authenticationResults = remainingResults;
  }
  return nextResult;
}

export const localAuthenticationModuleMock = {
  __esModule: true,
  AuthenticationType: AUTHENTICATION_TYPE,
  SecurityLevel: SECURITY_LEVEL,
  hasHardwareAsync: async () => currentState.hasHardware,
  isEnrolledAsync: async () => currentState.isEnrolled,
  getEnrolledLevelAsync: async () => currentState.enrolledLevel,
  supportedAuthenticationTypesAsync: async () => [...currentState.supportedAuthenticationTypes],
  authenticateAsync: async (options: LocalAuthenticationOptions = {}) => {
    authenticateAsyncCalls.push(options);
    return takeNextAuthenticationResult();
  },
  cancelAuthenticate: async () => undefined,
};

export const localAuthenticationMock = {
  AuthenticationType: AUTHENTICATION_TYPE,
  SecurityLevel: SECURITY_LEVEL,
  /** Overrides part of the device state, e.g. `set({ enrolledLevel: SecurityLevel.NONE })`. */
  set(partialState: Partial<LocalAuthenticationMockState>): void {
    currentState = { ...currentState, ...partialState };
  },
  /** Options passed to each authenticateAsync call, in order. */
  getAuthenticateAsyncCalls(): readonly LocalAuthenticationOptions[] {
    return authenticateAsyncCalls;
  },
  reset(): void {
    currentState = createDefaultState();
    authenticateAsyncCalls.length = 0;
  },
};
