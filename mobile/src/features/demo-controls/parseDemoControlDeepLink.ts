// DEMO ONLY (plan Phase 5): pure, strict parsing of the demo control deep links that let Maestro
// drive the fake backend and fake authenticator from outside the app:
//   trailmonitortags-demo://debug/scenario?revoked=1|0&offline=1|0&rosterValidForSeconds=<n>&latencyMs=<n>&reset=1
//   trailmonitortags-demo://debug/authenticator?passcodeSet=1|0&next=success|failure|cancel
//   trailmonitortags-demo://debug/lock
// Reached only through demoControlDeepLink.ts (itself behind the demo-gated inline require in
// app/+native-intent.tsx). Any unknown key, unknown value or empty control is rejected (null):
// nothing is applied from a link that is not entirely valid. No control can unlock the app.
import type { ParsedDeepLink } from '../scanner/deepLinkPath';

export const MAXIMUM_ROSTER_VALID_FOR_SECONDS = 30 * 24 * 60 * 60;
export const MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS = 60_000;

export type DemoNextAuthenticationOutcome = 'success' | 'failure' | 'cancel';

// Mirrors FakeApiScenario (src/api/fake/FakeApiClient.ts) without importing the fake, even as a
// type (a test forbids any `from '.../fake/'` outside it). Drift is caught by
// __tests__/features/demo-controls/demoControlDeepLink.test.ts, which compares the whole scenario.
export interface DemoFakeApiScenarioChanges {
  isDeviceRevoked?: boolean;
  isNetworkOffline?: boolean;
  rosterValidForMilliseconds?: number;
  simulatedLatencyInMilliseconds?: number;
}

export type DemoControlCommand =
  | {
      kind: 'scenario';
      /** Restore the default fake API scenario before applying `fakeApiScenarioChanges`. */
      shouldResetScenarioFirst: boolean;
      fakeApiScenarioChanges: DemoFakeApiScenarioChanges;
    }
  | {
      kind: 'authenticator';
      isDevicePasscodeSet?: boolean;
      nextAuthenticationOutcome?: DemoNextAuthenticationOutcome;
    }
  | { kind: 'lock' };

export type DemoControlName = DemoControlCommand['kind'];

const DEMO_CONTROL_NAMES: readonly DemoControlName[] = ['scenario', 'authenticator', 'lock'];
const NEXT_AUTHENTICATION_OUTCOMES: readonly DemoNextAuthenticationOutcome[] = [
  'success',
  'failure',
  'cancel',
];
const DECIMAL_DIGITS_PATTERN = /^[0-9]{1,10}$/;

/** The control a `debug/<name>` link names, or null for any other link (incl. `debug/scan`). */
export function findDemoControlName(parsedDeepLink: ParsedDeepLink): DemoControlName | null {
  const [firstSegment, secondSegment, ...extraSegments] = parsedDeepLink.routeSegments;
  if (firstSegment?.toLowerCase() !== 'debug' || extraSegments.length > 0) return null;
  const requestedControlName = secondSegment?.toLowerCase();
  return DEMO_CONTROL_NAMES.find((controlName) => controlName === requestedControlName) ?? null;
}

// Exactly "1" or "0"; anything else (true, yes, empty, 01) is invalid.
function parseBinaryFlag(rawValue: string): boolean | null {
  if (rawValue === '1') return true;
  if (rawValue === '0') return false;
  return null;
}

// Plain decimal digits within [0, maximum]; no sign, decimals, exponent or whitespace.
function parseBoundedWholeNumber(rawValue: string, maximum: number): number | null {
  if (!DECIMAL_DIGITS_PATTERN.test(rawValue)) return null;
  const parsedNumber = Number(rawValue);
  return parsedNumber <= maximum ? parsedNumber : null;
}

function parseScenarioCommand(queryParameters: Record<string, string>): DemoControlCommand | null {
  let shouldResetScenarioFirst = false;
  const fakeApiScenarioChanges: DemoFakeApiScenarioChanges = {};
  for (const [parameterName, rawValue] of Object.entries(queryParameters)) {
    switch (parameterName) {
      case 'reset': {
        if (rawValue !== '1') return null;
        shouldResetScenarioFirst = true;
        break;
      }
      case 'revoked': {
        const isDeviceRevoked = parseBinaryFlag(rawValue);
        if (isDeviceRevoked === null) return null;
        fakeApiScenarioChanges.isDeviceRevoked = isDeviceRevoked;
        break;
      }
      case 'offline': {
        const isNetworkOffline = parseBinaryFlag(rawValue);
        if (isNetworkOffline === null) return null;
        fakeApiScenarioChanges.isNetworkOffline = isNetworkOffline;
        break;
      }
      case 'rosterValidForSeconds': {
        const rosterValidForSeconds = parseBoundedWholeNumber(
          rawValue,
          MAXIMUM_ROSTER_VALID_FOR_SECONDS,
        );
        if (rosterValidForSeconds === null) return null;
        fakeApiScenarioChanges.rosterValidForMilliseconds = rosterValidForSeconds * 1000;
        break;
      }
      case 'latencyMs': {
        const simulatedLatencyInMilliseconds = parseBoundedWholeNumber(
          rawValue,
          MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS,
        );
        if (simulatedLatencyInMilliseconds === null) return null;
        fakeApiScenarioChanges.simulatedLatencyInMilliseconds = simulatedLatencyInMilliseconds;
        break;
      }
      default:
        return null;
    }
  }
  const changesSomething =
    shouldResetScenarioFirst || Object.keys(fakeApiScenarioChanges).length > 0;
  if (!changesSomething) return null;
  return { kind: 'scenario', shouldResetScenarioFirst, fakeApiScenarioChanges };
}

function parseAuthenticatorCommand(
  queryParameters: Record<string, string>,
): DemoControlCommand | null {
  const authenticatorCommand: Extract<DemoControlCommand, { kind: 'authenticator' }> = {
    kind: 'authenticator',
  };
  for (const [parameterName, rawValue] of Object.entries(queryParameters)) {
    switch (parameterName) {
      case 'passcodeSet': {
        const isDevicePasscodeSet = parseBinaryFlag(rawValue);
        if (isDevicePasscodeSet === null) return null;
        authenticatorCommand.isDevicePasscodeSet = isDevicePasscodeSet;
        break;
      }
      case 'next': {
        const nextAuthenticationOutcome = NEXT_AUTHENTICATION_OUTCOMES.find(
          (outcome) => outcome === rawValue,
        );
        if (nextAuthenticationOutcome === undefined) return null;
        authenticatorCommand.nextAuthenticationOutcome = nextAuthenticationOutcome;
        break;
      }
      default:
        return null;
    }
  }
  const changesSomething =
    authenticatorCommand.isDevicePasscodeSet !== undefined ||
    authenticatorCommand.nextAuthenticationOutcome !== undefined;
  return changesSomething ? authenticatorCommand : null;
}

/**
 * The command a control link asks for, or null when the link is not a valid control link (wrong
 * route, unknown parameter, bad value, nothing to change). Never throws for a parsed link.
 */
export function parseDemoControlDeepLink(
  parsedDeepLink: ParsedDeepLink,
): DemoControlCommand | null {
  const { queryParameters } = parsedDeepLink;
  switch (findDemoControlName(parsedDeepLink)) {
    case 'scenario':
      return parseScenarioCommand(queryParameters);
    case 'authenticator':
      return parseAuthenticatorCommand(queryParameters);
    case 'lock':
      return Object.keys(queryParameters).length === 0 ? { kind: 'lock' } : null;
    case null:
      return null;
  }
}
