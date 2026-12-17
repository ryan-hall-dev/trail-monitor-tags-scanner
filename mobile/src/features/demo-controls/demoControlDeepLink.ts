// DEMO ONLY (plan Phase 5): applies the demo control deep links (parseDemoControlDeepLink.ts) so
// Maestro can flip the fake backend and fake authenticator, or lock the app, from outside it.
// `offline=1` also shows the app as offline (held until `offline=0` or `reset=1`).
// Reach this module only through the demo-gated inline require in app/+native-intent.tsx (via
// demoDebugScanDeepLink.ts), never at top level. The fakes are loaded the same way.
//
// Unlike `debug/scan`, the controls work on every root route (locked, not activated, onboarding,
// revoked): they only change fake scenarios or lock the app, and never read or reveal data. No
// control can unlock: `lock` only ever sets `isLocked` true (appLock.ts forwards it to the lock
// controller, the same path a wipe uses), and an unlock still needs unlockApp().
import { logger } from '../../logging/logger';
import type { AuthenticationOutcome } from '../../session/reauth';
import { refreshDevicePasscodeStatus } from '../../session/reauth';
import { getSessionState, sessionStore } from '../../session/sessionStore';
import type { ParsedDeepLink } from '../scanner/deepLinkPath';
import {
  parseDemoControlDeepLink,
  type DemoControlCommand,
  type DemoNextAuthenticationOutcome,
} from './parseDemoControlDeepLink';

// Grepped for by scripts/check-no-demo-in-prod.sh: it must never appear in a production bundle,
// and must appear in a demo one. Kept as a property of the exported handler so bundlers cannot
// drop it as unused.
export const DEMO_CONTROLS_SENTINEL = 'TMT_DEMO_CONTROLS_SENTINEL';

const ROOT_PATH = '/';

const AUTHENTICATION_OUTCOME_BY_DEMO_OUTCOME: Record<
  DemoNextAuthenticationOutcome,
  AuthenticationOutcome
> = {
  success: { isAuthenticated: true },
  failure: { isAuthenticated: false, failureKind: 'authentication_failed' },
  cancel: { isAuthenticated: false, failureKind: 'user_cancel' },
};

function assertDemoBuild(): void {
  if (process.env.EXPO_PUBLIC_DEMO_MODE !== '1') {
    throw new Error('Demo control links are only available in demo builds.');
  }
}

// While the fake backend is offline the app must look offline too (Scan header pill, Settings
// "Connection"), but those read the OS network state, which stays online in the Simulator. This
// guard holds `isOnline` false until the scenario goes back online: it reverts any network event
// (the roster sync listener) that sets it true in between. Demo builds only (this module is).
let stopHoldingAppOffline: (() => void) | null = null;

function holdAppOffline(): void {
  stopHoldingAppOffline ??= sessionStore.subscribe((sessionState) => {
    if (sessionState.isOnline !== false) sessionState.setOnline(false);
  });
  getSessionState().setOnline(false);
}

function releaseAppOffline(): void {
  stopHoldingAppOffline?.();
  stopHoldingAppOffline = null;
  getSessionState().setOnline(true);
}

function applyScenarioCommand(command: Extract<DemoControlCommand, { kind: 'scenario' }>): void {
  assertDemoBuild();
  type FakeApiClientModule = typeof import('../../api/fake/FakeApiClient');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fakeApiClientModule = require('../../api/fake/FakeApiClient') as FakeApiClientModule;
  if (command.shouldResetScenarioFirst) fakeApiClientModule.resetFakeApiScenario();
  fakeApiClientModule.updateFakeApiScenario(command.fakeApiScenarioChanges);
  const { isNetworkOffline } = command.fakeApiScenarioChanges;
  if (isNetworkOffline === true) holdAppOffline();
  else if (isNetworkOffline === false || command.shouldResetScenarioFirst) releaseAppOffline();
}

function applyAuthenticatorCommand(
  command: Extract<DemoControlCommand, { kind: 'authenticator' }>,
): void {
  assertDemoBuild();
  type FakeDeviceAuthenticatorModule = typeof import('../../session/fake/FakeDeviceAuthenticator');
  const fakeAuthenticatorModule =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../../session/fake/FakeDeviceAuthenticator') as FakeDeviceAuthenticatorModule;
  fakeAuthenticatorModule.updateFakeDeviceAuthenticatorScenario({
    ...(command.isDevicePasscodeSet !== undefined && {
      isDevicePasscodeSet: command.isDevicePasscodeSet,
    }),
    ...(command.nextAuthenticationOutcome !== undefined && {
      nextAuthenticationOutcome:
        AUTHENTICATION_OUTCOME_BY_DEMO_OUTCOME[command.nextAuthenticationOutcome],
    }),
  });
  if (command.isDevicePasscodeSet === undefined) return;
  // Same re-check the app runs on every return to the foreground, so the gate reacts now.
  refreshDevicePasscodeStatus().catch((passcodeCheckError: unknown) => {
    logger.error('deep_link.demo_control_passcode_check_failed', { error: passcodeCheckError });
  });
}

function applyLockCommand(): void {
  const sessionState = getSessionState();
  if (!sessionState.isLocked) sessionState.setLocked(true);
}

function applyDemoControlCommand(command: DemoControlCommand): void {
  switch (command.kind) {
    case 'scenario':
      return applyScenarioCommand(command);
    case 'authenticator':
      return applyAuthenticatorCommand(command);
    case 'lock':
      return applyLockCommand();
  }
}

/**
 * Applies a `debug/scenario|authenticator|lock` link as a side effect and returns where to
 * navigate: nowhere (null) for a link arriving while the app runs, so the current screen stays;
 * `/` for the link that launched the app (the router needs an initial route) and for an invalid
 * control link (rejected, nothing applied). Throws only outside demo builds.
 */
function redirectDemoControlDeepLink(
  parsedDeepLink: ParsedDeepLink,
  isInitialLink: boolean,
): string | null {
  const command = parseDemoControlDeepLink(parsedDeepLink);
  if (command === null) {
    logger.warn('deep_link.debug_link_rejected', { reason: 'invalid_demo_control' });
    return ROOT_PATH;
  }
  applyDemoControlCommand(command);
  logger.info('deep_link.demo_control_applied', { control: command.kind });
  return isInitialLink ? ROOT_PATH : null;
}

export const demoControlDeepLinkHandler = {
  demoControlsSentinel: DEMO_CONTROLS_SENTINEL,
  redirectDemoControlDeepLink,
};
