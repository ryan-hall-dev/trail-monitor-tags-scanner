// DEMO ONLY. The DeviceAuthenticator used when EXPO_PUBLIC_DEMO_MODE=1, loaded only through the
// inline require in reauth.getDeviceAuthenticator(). The Simulator cannot drive Face ID from
// Maestro, so the e2e build authenticates through this fake instead.
//
// Scenario switches are module state so tests and the demo deep link can flip them.
import type { AuthenticationOutcome, DeviceAuthenticator } from '../reauth';

// Grepped for by scripts/check-no-demo-in-prod.sh: it must never appear in a production bundle.
// Kept as a property of the exported authenticator so bundlers cannot drop it as unused.
export const DEMO_AUTHENTICATOR_SENTINEL = 'TMT_DEMO_AUTHENTICATOR_SENTINEL';

export interface FakeDeviceAuthenticatorScenario {
  isDevicePasscodeSet: boolean;
  /** What every authenticate() call returns until changed. */
  nextAuthenticationOutcome: AuthenticationOutcome;
}

const DEFAULT_FAKE_DEVICE_AUTHENTICATOR_SCENARIO: FakeDeviceAuthenticatorScenario = {
  isDevicePasscodeSet: true,
  nextAuthenticationOutcome: { isAuthenticated: true },
};

let currentScenario: FakeDeviceAuthenticatorScenario = {
  ...DEFAULT_FAKE_DEVICE_AUTHENTICATOR_SCENARIO,
};

export function updateFakeDeviceAuthenticatorScenario(
  scenarioChanges: Partial<FakeDeviceAuthenticatorScenario>,
): void {
  currentScenario = { ...currentScenario, ...scenarioChanges };
}

export function resetFakeDeviceAuthenticatorScenario(): void {
  currentScenario = { ...DEFAULT_FAKE_DEVICE_AUTHENTICATOR_SCENARIO };
}

export const fakeDeviceAuthenticator: DeviceAuthenticator & { demoAuthenticatorSentinel: string } =
  {
    demoAuthenticatorSentinel: DEMO_AUTHENTICATOR_SENTINEL,
    async isDevicePasscodeSet() {
      return currentScenario.isDevicePasscodeSet;
    },
    async authenticate() {
      return currentScenario.nextAuthenticationOutcome;
    },
  };
