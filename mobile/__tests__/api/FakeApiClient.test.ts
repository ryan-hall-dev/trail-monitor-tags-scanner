import * as createApiClientModule from '../../src/api/createApiClient';
import { lazySharedApiClient } from '../../src/app-shell/AppShellProvider';
import type { ApiClient, ApiCredentials } from '../../src/api/ApiClient';
import {
  ActivationCodeRejectedError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagConflictError,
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
  DEMO_FIXTURE_DISTINCTIVE_RIDER_NAME,
  DEMO_FIXTURE_SENTINEL,
  DEMO_REPORT_INVENTORY_NUMBER_CONFLICT,
  DEMO_REPORT_INVENTORY_NUMBER_MALFORMED,
  DEMO_REPORT_INVENTORY_NUMBER_NOT_FOUND,
  DEMO_REPORT_INVENTORY_NUMBER_REPORTED,
  DEMO_REPORT_INVENTORY_NUMBER_SERVER_ERROR,
  DEMO_SCANNER_UUID,
  DEMO_UNREGISTERED_QR_TEXT,
  DEMO_CLUB_CLUSTER_NAME,
  DEMO_TAG_FIXTURES,
  findDemoTagFixture,
} from '../../src/api/fake/fixtures';

const FIXED_NOW = new Date('2026-12-15T12:00:00.000Z');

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
    expect(deviceActivation.clubName).toBe(DEMO_CLUB_CLUSTER_NAME);
  });

  it('rejects any other code and never as a wipe', async () => {
    const error = await createFakeClient()
      .activateDevice({ activationCode: 'NOT-A-CODE', deviceName: 'iPhone', platform: 'ios' })
      .catch((caughtError: unknown) => caughtError);

    expect(error).toBeInstanceOf(ActivationCodeRejectedError);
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
    ['valid_with_emergency_contact', 'valid', undefined, true],
    ['valid_without_emergency_contact', 'valid', undefined, false],
    ['expired', 'expired', 'expired', true],
    ['not_yet_valid', 'expired', 'not_yet_valid', true],
    ['rider_inactive', 'revoked', 'rider_inactive', true],
    ['rider_cancelled', 'revoked', 'rider_cancelled', true],
    ['revoked', 'revoked', 'tag_revoked', true],
    ['tag_damaged', 'revoked', 'tag_damaged', true],
    ['unrecognised_status_cancelled', 'cancelled', undefined, true],
  ] as const)(
    'returns %s with status %s and reason %s',
    async (fixtureId, expectedTagStatus, expectedReason, hasContact) => {
      const fakeApiClient = createFakeClient();
      const credentials = await activateDemoDevice(fakeApiClient);
      const fixture = findDemoTagFixture(fixtureId);

      const tagLookupResult = await fakeApiClient.lookupTag({ qrId: fixture.qrText }, credentials);

      expect(tagLookupResult.tagStatus).toBe(expectedTagStatus);
      expect(tagLookupResult.reason).toBe(expectedReason);
      expect(tagLookupResult.riderName).toBe(fixture.wireRider.rider_name);
      expect(tagLookupResult.emergencyContact !== undefined).toBe(hasContact);
    },
  );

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

    // Laravel's toIso8601String() format: an offset, not "Z".
    expect(rosterDownload.validUntil).toBe('2026-12-16T12:00:00+00:00');
    expect(rosterDownload.clubName).toBe(DEMO_CLUB_CLUSTER_NAME);
    const rosterHashes = rosterDownload.entries.map((entry) => entry.qrIdHash);
    expect(rosterHashes).not.toContain(findDemoTagFixture('other_club').qrIdHash);
    expect(rosterHashes).toContain(findDemoTagFixture('valid_with_emergency_contact').qrIdHash);
    expect(rosterDownload.entries).toHaveLength(
      DEMO_TAG_FIXTURES.filter((fixture) => fixture.isInDemoClub).length,
    );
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

describe('FakeApiClient reportTag', () => {
  async function reportInventoryNumber(
    inventoryNumber: string,
    fakeApiClient = createFakeClient(),
  ) {
    const credentials = await activateDemoDevice(fakeApiClient);
    return fakeApiClient.reportTag({ inventoryNumber, reason: 'damaged' }, credentials);
  }

  it('reports a tag, then answers already_reported on a repeat', async () => {
    const fakeApiClient = createFakeClient();

    await expect(
      reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_REPORTED, fakeApiClient),
    ).resolves.toEqual({ status: 'reported' });
    await expect(
      reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_REPORTED, fakeApiClient),
    ).resolves.toEqual({ status: 'already_reported' });
  });

  it('reports any other TM- number', async () => {
    await expect(reportInventoryNumber('TM-00012345')).resolves.toEqual({ status: 'reported' });
  });

  it('answers 404 as tag not found', async () => {
    await expect(
      reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_NOT_FOUND),
    ).rejects.toBeInstanceOf(TagNotFoundError);
  });

  it('answers 409 as a tag conflict', async () => {
    await expect(
      reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_CONFLICT),
    ).rejects.toBeInstanceOf(TagConflictError);
  });

  it('answers 422 as an unexpected-status contract error, like the real client', async () => {
    const error = await reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_MALFORMED).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(ContractError);
    expect(error).toMatchObject({ httpStatus: 422 });
  });

  it('answers the 503 number as a server error', async () => {
    const error = await reportInventoryNumber(DEMO_REPORT_INVENTORY_NUMBER_SERVER_ERROR).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(NetworkError);
    expect(error).toMatchObject({ failureKind: 'server_error' });
  });

  it('fails like a revoked device or a dropped connection', async () => {
    const fakeApiClient = createFakeClient();
    const credentials = await activateDemoDevice(fakeApiClient);
    const request = { inventoryNumber: 'TM-00000001', reason: 'lost' } as const;

    updateFakeApiScenario({ isDeviceRevoked: true });
    await expect(fakeApiClient.reportTag(request, credentials)).rejects.toBeInstanceOf(
      DeviceRevokedError,
    );
    updateFakeApiScenario({ isDeviceRevoked: false, isNetworkOffline: true });
    await expect(fakeApiClient.reportTag(request, credentials)).rejects.toMatchObject({
      failureKind: 'connection_failed',
    });
  });
});

describe('lazySharedApiClient reportTag', () => {
  it('delegates to the shared client resolved at call time', async () => {
    const reportTag = jest.fn(async () => ({ status: 'reported' as const }));
    const getSharedApiClientSpy = jest
      .spyOn(createApiClientModule, 'getSharedApiClient')
      .mockReturnValue({ reportTag } as unknown as ApiClient);
    const request = { inventoryNumber: 'TM-00000001', reason: 'stolen' } as const;
    const credentials = { authenticationToken: 'x' };
    const signal = new AbortController().signal;

    await expect(lazySharedApiClient.reportTag(request, credentials, signal)).resolves.toEqual({
      status: 'reported',
    });

    expect(reportTag).toHaveBeenCalledWith(request, credentials, signal);
    getSharedApiClientSpy.mockRestore();
  });
});
