// verifyScan against the demo FakeApiClient and the real repositories (SQLite through the
// better-sqlite3 adapter), with the roster synced the way the app will: downloadRoster → replaceRoster.
import type { ApiCredentials } from '../../src/api/ApiClient';
import { DeviceRevokedError } from '../../src/api/errors';
import {
  FakeApiClient,
  resetFakeApiScenario,
  updateFakeApiScenario,
} from '../../src/api/fake/FakeApiClient';
import {
  DEMO_ACCEPTED_ACTIVATION_CODE,
  DEMO_CLUB_NAME,
  DEMO_UNREGISTERED_QR_TEXT,
  findDemoTagFixture,
  type DemoTagFixtureId,
} from '../../src/api/fake/fixtures';
import { rosterResponseSchema } from '../../src/api/schemas';
import { logger } from '../../src/logging/logger';
import { verifyScan } from '../../src/scan/verifyScan';
import { closeDatabase, openEncryptedDatabase } from '../../src/storage/database';
import { getById, listToday } from '../../src/storage/historyRepository';
import { replaceRoster } from '../../src/storage/rosterRepository';

const SCAN_TIME = new Date(2026, 11, 15, 12, 0, 0);
const ROSTER_SYNC_TIME = new Date(2026, 11, 15, 8, 0, 0);
const ONE_DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

const validFixture = findDemoTagFixture('valid_with_emergency_contact');

async function activateAndSyncRoster(fakeApiClient: FakeApiClient): Promise<ApiCredentials> {
  const credentials = await fakeApiClient.activateDevice({
    activationCode: DEMO_ACCEPTED_ACTIVATION_CODE,
    deviceName: 'iPhone',
    platform: 'ios',
  });
  const rosterDownload = await fakeApiClient.downloadRoster(credentials);
  await replaceRoster(rosterDownload.entries, {
    validUntil: rosterDownload.validUntil,
    syncedAt: ROSTER_SYNC_TIME.toISOString(),
    clubName: DEMO_CLUB_NAME,
  });
  return credentials;
}

describe('verifyScan with FakeApiClient and real repositories', () => {
  let fakeApiClient: FakeApiClient;
  let credentials: ApiCredentials;

  const scan = (rawPayload: string, now: Date = SCAN_TIME) =>
    verifyScan({
      rawPayload,
      apiClient: fakeApiClient,
      credentials,
      isSessionCurrent: () => true,
      now: () => now,
    });

  beforeEach(async () => {
    resetFakeApiScenario();
    await openEncryptedDatabase();
    fakeApiClient = new FakeApiClient({ now: () => ROSTER_SYNC_TIME });
    credentials = await activateAndSyncRoster(fakeApiClient);
  });

  afterEach(async () => {
    resetFakeApiScenario();
    await closeDatabase();
  });

  it('verifies a valid tag online and stores the snapshot for ICE', async () => {
    const { historyId, scanResult } = await scan(validFixture.qrText);

    expect(scanResult).toMatchObject({
      status: 'valid',
      source: 'online',
      riderName: validFixture.wireRider.rider_name,
      clubName: DEMO_CLUB_NAME,
      emergencyContact: {
        name: validFixture.wireRider.ice_name,
        phone: validFixture.wireRider.ice_phone,
      },
    });
    expect(scanResult.rosterSyncedAt).toBeUndefined();
    expect(await getById(historyId)).toMatchObject({
      status: 'valid',
      emergencyContact: scanResult.emergencyContact,
    });
  });

  it('falls back to the synced roster when the network is off', async () => {
    updateFakeApiScenario({ isNetworkOffline: true });

    const { scanResult } = await scan(validFixture.qrText.toUpperCase());

    expect(scanResult).toMatchObject({
      status: 'valid',
      source: 'offline',
      qrId: validFixture.qrText,
      riderName: validFixture.wireRider.rider_name,
      clubName: DEMO_CLUB_NAME,
      emergencyContact: {
        name: validFixture.wireRider.ice_name,
        phone: validFixture.wireRider.ice_phone,
      },
      rosterSyncedAt: ROSTER_SYNC_TIME.toISOString(),
    });
  });

  it('refuses the roster offline once it has expired', async () => {
    updateFakeApiScenario({ isNetworkOffline: true });
    const afterRosterExpiry = new Date(ROSTER_SYNC_TIME.getTime() + ONE_DAY_IN_MILLISECONDS);

    const { scanResult } = await scan(validFixture.qrText, afterRosterExpiry);

    expect(scanResult).toEqual({
      status: 'unable_to_verify',
      reason: 'roster_expired',
      source: 'offline',
      qrId: validFixture.qrText,
      scannedAt: afterRosterExpiry.toISOString(),
    });
  });

  const REASON_FIXTURES: readonly (readonly [DemoTagFixtureId, string, string])[] = [
    ['expired', 'expired', 'expired'],
    ['not_yet_valid', 'expired', 'not_yet_valid'],
    ['rider_inactive', 'revoked', 'rider_inactive'],
    ['rider_cancelled', 'revoked', 'rider_cancelled'],
    ['revoked', 'revoked', 'tag_revoked'],
    ['tag_damaged', 'revoked', 'tag_damaged'],
  ];

  describe.each([
    ['online', false],
    ['offline', true],
  ])('reason fixtures (%s)', (mode, isNetworkOffline) => {
    it.each(REASON_FIXTURES)(
      '%s fixture carries tagReason %s/%s',
      async (fixtureId, status, reason) => {
        updateFakeApiScenario({ isNetworkOffline });

        const { scanResult } = await scan(findDemoTagFixture(fixtureId).qrText);

        expect(scanResult).toMatchObject({ status, tagReason: reason, source: mode });
        expect(scanResult.riderName).toBeDefined();
      },
    );
  });

  it('shows Invalid QR (tag not found) online for another club’s tag, without personal data', async () => {
    const { historyId, scanResult } = await scan(findDemoTagFixture('other_club').qrText);

    expect(scanResult).toMatchObject({
      status: 'invalid_qr',
      invalidQrCause: 'tag_not_found',
      qrId: '',
    });
    expect(scanResult.riderName).toBeUndefined();
    expect(scanResult.clubName).toBeUndefined();
    expect(scanResult.emergencyContact).toBeUndefined();
    expect(await getById(historyId)).toMatchObject({ status: 'invalid_qr', qrId: '' });
  });

  it('keeps another club’s tag as Unable to verify (unknown tag) offline', async () => {
    updateFakeApiScenario({ isNetworkOffline: true });

    const { scanResult } = await scan(findDemoTagFixture('other_club').qrText);

    expect(scanResult).toMatchObject({ status: 'unable_to_verify', reason: 'unknown_tag' });
    expect(scanResult.riderName).toBeUndefined();
    expect(scanResult.clubName).toBeUndefined();
    expect(scanResult.emergencyContact).toBeUndefined();
  });

  it.each([
    ['online', false],
    ['offline', true],
  ])('maps the cancelled demo tag to Unable to verify (%s)', async (_mode, isNetworkOffline) => {
    updateFakeApiScenario({ isNetworkOffline });

    const { scanResult } = await scan(findDemoTagFixture('unrecognised_status_cancelled').qrText);

    expect(scanResult).toMatchObject({
      status: 'unable_to_verify',
      reason: 'unrecognised_status',
    });
    expect(scanResult.riderName).toBeUndefined();
  });

  it('maps an unregistered tag to Invalid QR (tag not found) online', async () => {
    const { scanResult } = await scan(DEMO_UNREGISTERED_QR_TEXT);

    expect(scanResult).toMatchObject({ status: 'invalid_qr', invalidQrCause: 'tag_not_found' });
  });

  it('maps a malformed QR to Invalid QR (not a TMT code)', async () => {
    const { scanResult } = await scan('https://example.com/not-a-trail-monitor-tag');

    expect(scanResult).toMatchObject({ status: 'invalid_qr', invalidQrCause: 'not_a_tmt_code' });
  });

  it('logs only the dropped row count when a roster row with reason text is invalid', () => {
    const warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const goodRow = {
      qr_id_hash: 'ab'.repeat(32),
      tag_status: 'revoked',
      reason: 'tag_damaged',
      rider_name: 'Rider Example',
      club_name: 'Example Club',
    };
    try {
      rosterResponseSchema.parse({
        data: [goodRow, { ...goodRow, qr_id_hash: 'not-a-hash', reason: 'secret_reason_text' }],
        meta: {
          club_cluster: { name: 'Example Cluster' },
          valid_until: new Date(SCAN_TIME.getTime() + ONE_DAY_IN_MILLISECONDS).toISOString(),
        },
      });

      expect(warnSpy.mock.calls).toEqual([
        ['api.roster_invalid_rows_dropped', { droppedRiderCount: 1 }],
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('rethrows revocation without storing the scan', async () => {
    updateFakeApiScenario({ isDeviceRevoked: true });

    await expect(scan(validFixture.qrText)).rejects.toBeInstanceOf(DeviceRevokedError);
    expect(await listToday(SCAN_TIME)).toEqual([]);
  });
});
