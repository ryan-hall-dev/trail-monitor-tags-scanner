// parseDemoControlDeepLink: strict parsing of the demo control links. Anything not entirely valid
// is null (rejected), and no command shape exists that could unlock the app.
import {
  MAXIMUM_ROSTER_VALID_FOR_SECONDS,
  MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS,
  findDemoControlName,
  parseDemoControlDeepLink,
} from '../../../src/features/demo-controls/parseDemoControlDeepLink';
import { parseDeepLink } from '../../../src/features/scanner/deepLinkPath';

function parseLink(link: string) {
  return parseDemoControlDeepLink(parseDeepLink(link));
}

describe('findDemoControlName', () => {
  it.each([
    ['trailmonitortags-demo://debug/scenario?revoked=1', 'scenario'],
    ['/debug/authenticator', 'authenticator'],
    ['trailmonitortags-demo://DEBUG/Lock', 'lock'],
  ])('names the control of %p', (link, expectedControlName) => {
    expect(findDemoControlName(parseDeepLink(link))).toBe(expectedControlName);
  });

  it.each([
    'trailmonitortags-demo://debug/scan?payload=valid',
    'trailmonitortags-demo://debug',
    'trailmonitortags-demo://debug/unlock',
    'trailmonitortags-demo://debug/lock/now',
    'trailmonitortags-demo://lock',
    'trailmonitortags-demo://settings/scenario',
  ])('returns null for %p (not a control link)', (link) => {
    expect(findDemoControlName(parseDeepLink(link))).toBeNull();
  });
});

describe('debug/scenario', () => {
  it('maps every parameter onto the fake API scenario', () => {
    expect(
      parseLink(
        'trailmonitortags-demo://debug/scenario?revoked=1&offline=0&rosterValidForSeconds=120&latencyMs=1500',
      ),
    ).toEqual({
      kind: 'scenario',
      shouldResetScenarioFirst: false,
      fakeApiScenarioChanges: {
        isDeviceRevoked: true,
        isNetworkOffline: false,
        rosterValidForMilliseconds: 120_000,
        simulatedLatencyInMilliseconds: 1500,
      },
    });
  });

  it('accepts reset on its own and together with changes', () => {
    expect(parseLink('/debug/scenario?reset=1')).toEqual({
      kind: 'scenario',
      shouldResetScenarioFirst: true,
      fakeApiScenarioChanges: {},
    });
    expect(parseLink('/debug/scenario?reset=1&offline=1')).toEqual({
      kind: 'scenario',
      shouldResetScenarioFirst: true,
      fakeApiScenarioChanges: { isNetworkOffline: true },
    });
  });

  it('accepts the numeric bounds', () => {
    expect(
      parseLink(
        `/debug/scenario?rosterValidForSeconds=${MAXIMUM_ROSTER_VALID_FOR_SECONDS}&latencyMs=0`,
      ),
    ).toMatchObject({
      fakeApiScenarioChanges: {
        rosterValidForMilliseconds: MAXIMUM_ROSTER_VALID_FOR_SECONDS * 1000,
        simulatedLatencyInMilliseconds: 0,
      },
    });
    expect(parseLink('/debug/scenario?rosterValidForSeconds=0')).toMatchObject({
      fakeApiScenarioChanges: { rosterValidForMilliseconds: 0 },
    });
    expect(
      parseLink(`/debug/scenario?latencyMs=${MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS}`),
    ).toMatchObject({
      fakeApiScenarioChanges: {
        simulatedLatencyInMilliseconds: MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS,
      },
    });
  });

  it.each([
    '/debug/scenario',
    '/debug/scenario?',
    '/debug/scenario?revoked=true',
    '/debug/scenario?revoked=',
    '/debug/scenario?revoked',
    '/debug/scenario?revoked=01',
    '/debug/scenario?offline=yes',
    '/debug/scenario?reset=0',
    '/debug/scenario?reset=true',
    '/debug/scenario?rosterValidForSeconds=-1',
    '/debug/scenario?rosterValidForSeconds=1.5',
    '/debug/scenario?rosterValidForSeconds=1e3',
    '/debug/scenario?rosterValidForSeconds=%2012',
    '/debug/scenario?rosterValidForSeconds=0x10',
    `/debug/scenario?rosterValidForSeconds=${MAXIMUM_ROSTER_VALID_FOR_SECONDS + 1}`,
    `/debug/scenario?latencyMs=${MAXIMUM_SIMULATED_LATENCY_IN_MILLISECONDS + 1}`,
    '/debug/scenario?latencyMs=99999999999',
    '/debug/scenario?Revoked=1',
    '/debug/scenario?revoked=1&unknown=1',
    '/debug/scenario?revoked=1&__proto__=x',
    '/debug/scenario?revoked=1&constructor=x',
    '/debug/scenario?isDeviceRevoked=true',
    '/debug/scenario?unlock=1',
  ])('rejects %p', (link) => {
    expect(parseLink(link)).toBeNull();
  });
});

describe('debug/authenticator', () => {
  it.each([
    ['next=success', { nextAuthenticationOutcome: 'success' }],
    ['next=failure', { nextAuthenticationOutcome: 'failure' }],
    ['next=cancel', { nextAuthenticationOutcome: 'cancel' }],
    ['passcodeSet=0', { isDevicePasscodeSet: false }],
    [
      'passcodeSet=1&next=failure',
      { isDevicePasscodeSet: true, nextAuthenticationOutcome: 'failure' },
    ],
  ])('parses %p', (query, expectedChanges) => {
    expect(parseLink(`trailmonitortags-demo://debug/authenticator?${query}`)).toEqual({
      kind: 'authenticator',
      ...expectedChanges,
    });
  });

  it.each([
    '/debug/authenticator',
    '/debug/authenticator?next=',
    '/debug/authenticator?next=SUCCESS',
    '/debug/authenticator?next=unlock',
    '/debug/authenticator?next=success&unlock=1',
    '/debug/authenticator?passcodeSet=true',
    '/debug/authenticator?passcodeSet=2',
    '/debug/authenticator?reset=1',
  ])('rejects %p', (link) => {
    expect(parseLink(link)).toBeNull();
  });
});

describe('debug/lock', () => {
  it('parses a bare lock link', () => {
    expect(parseLink('trailmonitortags-demo://debug/lock')).toEqual({ kind: 'lock' });
  });

  it.each(['/debug/lock?locked=0', '/debug/lock?unlock=1', '/debug/lock?x='])(
    'rejects %p (lock takes no parameters, so it cannot be turned into an unlock)',
    (link) => {
      expect(parseLink(link)).toBeNull();
    },
  );
});

it('never parses a link into anything but scenario, authenticator or lock', () => {
  for (const link of ['/debug/unlock', '/debug/scan?payload=valid', '/history', '/']) {
    expect(parseLink(link)).toBeNull();
  }
});
