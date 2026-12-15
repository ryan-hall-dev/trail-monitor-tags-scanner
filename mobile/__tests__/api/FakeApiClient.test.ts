import type { ApiCredentials } from '../../src/api/ApiClient';
import {
  ActivationCodeExpiredError,
  ActivationCodeRejectedError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagNotFoundError,
} from '../../src/api/errors';
import {
  FakeApiClient,
  getFakeApiScenario,
  resetFakeApiScenario,
  ROSTER_EXPIRING_SOON_VALID_FOR_MILLISECONDS,
  updateFakeApiScenario,
} from '../../src/api/fake/FakeApiClient';
import {
  DEMO_ACCEPTED_ACTIVATION_CODE,
  DEMO_EXPIRED_ACTIVATION_CODE,
  DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
  DEMO_FIXTURE_SENTINEL,
  DEMO_SCANNER_UUID,
  DEMO_UNREGISTERED_QR_TEXT,
  findDemoTagFixture,
} from '../../src/api/fake/fixtures';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');
const ONE_DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

function createFakeClient() {
  return new FakeApiClient({ now: () => FIXED_NOW });
}

async function activateDemoDevice(fakeApiClient: FakeApiClient): Promise<ApiCredentials> {
  return fakeApiClient.activateDevice({
    activationCode: DEMO_ACCEPTED_ACTIVATION_CODE,
    deviceName: 'iPhone',
    platform: 'ios',
  });
}

afterEach(() => {
  resetFakeApiScenario();
});

describe('FakeApiClient activation', () => {
  it('accepts the documented demo code (case and whitespace tolerant)', async () => {
    const deviceActivation = await createFakeClient().activateDevice({
      activationCode: ` ${DEMO_ACCEPTED_ACTIVATION_CODE.toLowerCase()} `,
      deviceName: 'iPhone',
      platform: 'ios',
    });

    expect(deviceActivation.scannerUuid).toBe(DEMO_SCANNER_UUID);
    expect(deviceActivation.authenticationToken).not.toBe('');
  });

  it('rejects any other code and never as a wipe', async () => {
    const error = await createFakeClient()
      .activateDevice({ activationCode: 'NOT-A-CODE', deviceName: 'iPhone', platform: 'ios' })
      .catch((caughtError: unknown) => caughtError);

    expect(error).toBeInstanceOf(ActivationCodeRejectedError);
  });

  it('reports the demo expired code as expired', async () => {
    await expect(
      createFakeClient().activateDevice({
        activationCode: DEMO_EXPIRED_ACTIVATION_CODE,
        deviceName: 'iPhone',
        platform: 'ios',
      }),
    ).rejects.toBeInstanceOf(ActivationCodeExpiredError);
  });

  it('still activates while the revoke switch is on (activation is unauthenticated)', async () => {
    updateFakeApiScenario({ isDeviceRevoked: true });

    await expect(activateDemoDevice(createFakeClient())).resolves.toMatchObject({
      scannerUuid: DEMO_SCANNER_UUID,
    });
  });
});

describe('FakeApiClient lookup', () => {
  it.each([
    ['valid_with_emergency_contact', 'valid', true],
    ['valid_without_emergency_contact', 'valid', false],
    ['expired', 'expired', true],
    ['revoked', 'revoked', true],
    ['unrecognised_status_cancelled', 'cancelled', true],
  ] as const)('returns %s with status %s', async (fixtureId, expectedTagStatus, hasContact) => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);
    const fixture = findDemoTagFixture(fixtureId);

    const tagLookupResult = await fakeApiClient.lookupTag({ qrId: fixture.qrText }, credentials);

    expect(tagLookupResult.tagStatus).toBe(expectedTagStatus);
    expect(tagLookupResult.riderName).toBe(fixture.wireRider.rider_name);
    expect(tagLookupResult.emergencyContact !== undefined).toBe(hasContact);
  });

  it.each([
    ['an other-club tag', findDemoTagFixture('other_club').qrText],
    ['an unregistered tag', DEMO_UNREGISTERED_QR_TEXT],
  ])('answers %s with TagNotFoundError', async (_description, qrId) => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);

    await expect(fakeApiClient.lookupTag({ qrId }, credentials)).rejects.toBeInstanceOf(
      TagNotFoundError,
    );
  });
});

describe('FakeApiClient roster', () => {
  it('excludes the other club and expires 24 h after download by default', async () => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);

    const rosterDownload = await fakeApiClient.downloadRoster(credentials);

    expect(rosterDownload.validUntil).toBe(
      new Date(FIXED_NOW.getTime() + ONE_DAY_IN_MILLISECONDS).toISOString(),
    );
    const rosterHashes = rosterDownload.entries.map((entry) => entry.qrIdHash);
    expect(rosterHashes).not.toContain(findDemoTagFixture('other_club').qrIdHash);
    expect(rosterHashes).toContain(findDemoTagFixture('valid_with_emergency_contact').qrIdHash);
    expect(rosterDownload.entries).toHaveLength(5);
    expect(rosterDownload.entries.map((entry) => entry.riderName)).toContain(
      DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
    );
  });

  it('can hand out a roster that expires soon', async () => {
    updateFakeApiScenario({
      rosterValidForMilliseconds: ROSTER_EXPIRING_SOON_VALID_FOR_MILLISECONDS,
    });
    const fakeApiClient = createFakeClient();

    const rosterDownload = await fakeApiClient.downloadRoster(
      await activateDemoDevice(fakeApiClient),
    );

    expect(Date.parse(rosterDownload.validUntil) - FIXED_NOW.getTime()).toBe(
      ROSTER_EXPIRING_SOON_VALID_FOR_MILLISECONDS,
    );
  });
});

describe('FakeApiClient switches', () => {
  it('answers authenticated calls with DeviceRevokedError when revoked', async () => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);
    updateFakeApiScenario({ isDeviceRevoked: true });

    await expect(fakeApiClient.downloadRoster(credentials)).rejects.toBeInstanceOf(
      DeviceRevokedError,
    );
    await expect(
      fakeApiClient.lookupTag({ qrId: findDemoTagFixture('expired').qrText }, credentials),
    ).rejects.toBeInstanceOf(DeviceRevokedError);
  });

  it('treats an empty bearer value as revoked', async () => {
    await expect(
      createFakeClient().downloadRoster({ authenticationToken: '' }),
    ).rejects.toBeInstanceOf(DeviceRevokedError);
  });

  it('fails every call with NetworkError when the network is off', async () => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);
    updateFakeApiScenario({ isNetworkOffline: true });

    await expect(activateDemoDevice(fakeApiClient)).rejects.toBeInstanceOf(NetworkError);
    await expect(fakeApiClient.downloadRoster(credentials)).rejects.toBeInstanceOf(NetworkError);
    await expect(
      fakeApiClient.lookupTag({ qrId: findDemoTagFixture('revoked').qrText }, credentials),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it('resets every switch to the defaults', () => {
    const defaultScenario = getFakeApiScenario();
    updateFakeApiScenario({
      isDeviceRevoked: true,
      isNetworkOffline: true,
      simulatedLatencyInMilliseconds: 5,
    });

    resetFakeApiScenario();

    expect(getFakeApiScenario()).toEqual(defaultScenario);
    expect(defaultScenario).toMatchObject({ isDeviceRevoked: false, isNetworkOffline: false });
  });

  it('cancels a call during simulated latency when the caller aborts', async () => {
    jest.useFakeTimers();
    try {
      updateFakeApiScenario({ simulatedLatencyInMilliseconds: 500 });
      const fakeApiClient = createFakeClient();
      const callerAbortController = new AbortController();

      const pendingRoster = fakeApiClient.downloadRoster(
        { authenticationToken: 'x' },
        callerAbortController.signal,
      );
      callerAbortController.abort();

      await expect(pendingRoster).rejects.toBeInstanceOf(RequestCancelledError);
    } finally {
      jest.useRealTimers();
    }
  });

  it('exposes the bundle-check sentinel', () => {
    expect(createFakeClient().demoFixtureSentinel).toBe(DEMO_FIXTURE_SENTINEL);
  });
});
