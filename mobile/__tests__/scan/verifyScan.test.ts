import type { ApiClient, ApiCredentials, TagLookupResult } from '../../src/api/ApiClient';
import {
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagNotFoundError,
} from '../../src/api/errors';
import type { RosterEntry, ScanResult, TagReason } from '../../src/domain/types';
import { logger } from '../../src/logging/logger';
import { sha256Hex } from '../../src/scan/hash';
import {
  INVALID_QR_HISTORY_QR_ID,
  StaleScanSessionError,
  verifyScan,
  type VerifyScanOptions,
} from '../../src/scan/verifyScan';
import { closeDatabase, openEncryptedDatabase } from '../../src/storage/database';
import { getById, insertScanSnapshot, listToday } from '../../src/storage/historyRepository';
import { replaceRoster } from '../../src/storage/rosterRepository';

// Local-time instants (jest.config.js pins TZ to Europe/London).
const SCAN_TIME = new Date(2026, 11, 15, 12, 0, 0);
const YESTERDAY_EVENING = new Date(2026, 11, 14, 20, 0, 0);
const ROSTER_SYNCED_AT = new Date(2026, 11, 15, 6, 0, 0).toISOString();
const ONE_HOUR_IN_MILLISECONDS = 60 * 60 * 1000;
const ROSTER_VALID_UNTIL = new Date(SCAN_TIME.getTime() + ONE_HOUR_IN_MILLISECONDS).toISOString();

const SCANNED_QR_ID = '5ca17e00'.repeat(8);
const OTHER_QR_ID = '0be7ed00'.repeat(8);
const RIDER_NAME = 'Rider Example';
const CLUB_NAME = 'Example Club';
const EMERGENCY_CONTACT = { name: 'Contact Example', phone: '+44 7700 900111' };
const MEMBERSHIP_VALID_UNTIL = '2027-03-31';

// Built at runtime so no credential-shaped literal sits in the source.
const TEST_CREDENTIALS: ApiCredentials = { authenticationToken: ['unit', 'test'].join('-') };

type LookupTagImplementation = ApiClient['lookupTag'];

function createStubApiClient(lookupTag: LookupTagImplementation): ApiClient {
  return {
    activateDevice: () => Promise.reject(new Error('activateDevice is not used by verifyScan')),
    lookupTag: jest.fn(lookupTag),
    downloadRoster: () => Promise.reject(new Error('downloadRoster is not used by verifyScan')),
    reportTag: () => Promise.reject(new Error('reportTag is not used by verifyScan')),
  };
}

function lookupAnswers(tagStatus: string, overrides: Partial<TagLookupResult> = {}) {
  return async (): Promise<TagLookupResult> => ({
    tagStatus,
    riderName: RIDER_NAME,
    clubName: CLUB_NAME,
    emergencyContact: EMERGENCY_CONTACT,
    ...overrides,
  });
}

function lookupFailsWith(error: Error): LookupTagImplementation {
  return async () => {
    throw error;
  };
}

const REASON_CASES: readonly (readonly ['expired' | 'revoked', TagReason])[] = [
  ['expired', 'expired'],
  ['expired', 'not_yet_valid'],
  ['revoked', 'rider_inactive'],
  ['revoked', 'rider_cancelled'],
  ['revoked', 'tag_revoked'],
  ['revoked', 'tag_damaged'],
];
const UNKNOWN_WIRE_REASON = 'brand_new_backend_reason';

const FALLBACK_ERRORS: readonly (readonly [string, () => Error])[] = [
  ['NetworkError (timeout)', () => new NetworkError('lookup', 'timeout')],
  ['NetworkError (server error)', () => new NetworkError('lookup', 'server_error')],
  ['ContractError', () => new ContractError('lookup', 'schema_mismatch')],
];

function runVerifyScan(
  apiClient: ApiClient,
  overrides: Partial<VerifyScanOptions> = {},
): ReturnType<typeof verifyScan> {
  return verifyScan({
    rawPayload: SCANNED_QR_ID,
    apiClient,
    credentials: TEST_CREDENTIALS,
    isSessionCurrent: () => true,
    now: () => SCAN_TIME,
    ...overrides,
  });
}

async function storeRoster(
  entries: readonly Omit<RosterEntry, 'qrIdHash'>[],
  validUntil: string = ROSTER_VALID_UNTIL,
): Promise<void> {
  const qrIdHash = await sha256Hex(SCANNED_QR_ID);
  await replaceRoster(
    entries.map((entry) => ({ ...entry, qrIdHash })),
    { validUntil, syncedAt: ROSTER_SYNCED_AT, clubName: CLUB_NAME },
  );
}

function rosterRider(tagStatus: string, reason?: string): Omit<RosterEntry, 'qrIdHash'> {
  return {
    tagStatus,
    ...(reason === undefined ? {} : { reason }),
    riderName: RIDER_NAME,
    clubName: CLUB_NAME,
    emergencyContact: EMERGENCY_CONTACT,
    membershipValidUntil: MEMBERSHIP_VALID_UNTIL,
  };
}

function expectNoPersonalData(scanResult: Omit<ScanResult, 'qrId' | 'scannedAt'>): void {
  expect(scanResult.riderName).toBeUndefined();
  expect(scanResult.clubName).toBeUndefined();
  expect(scanResult.emergencyContact).toBeUndefined();
  expect(scanResult.membershipValidUntil).toBeUndefined();
}

async function expectStoredSnapshotMatches(historyId: string, scanResult: ScanResult) {
  // History keeps neither the previous-scan time nor the reason/cause (result-panel only).
  const {
    previouslyScannedAt: _previouslyScannedAt,
    tagReason: _tagReason,
    invalidQrCause: _invalidQrCause,
    ...snapshotFields
  } = scanResult;
  expect(await getById(historyId)).toEqual({ id: historyId, ...snapshotFields });
}

async function expectNothingStored(): Promise<void> {
  expect(await listToday(SCAN_TIME)).toEqual([]);
}

describe('verifyScan', () => {
  beforeEach(async () => {
    await openEncryptedDatabase();
  });

  afterEach(async () => {
    await closeDatabase();
  });

  describe('invalid payload', () => {
    it('returns Invalid QR without a lookup or personal data, and stores no scanned text', async () => {
      const apiClient = createStubApiClient(lookupAnswers('valid'));

      const { historyId, scanResult } = await runVerifyScan(apiClient, {
        rawPayload: 'https://example.com/not-a-trail-monitor-tag',
      });

      expect(apiClient.lookupTag).not.toHaveBeenCalled();
      expect(scanResult).toEqual({
        status: 'invalid_qr',
        invalidQrCause: 'not_a_tmt_code',
        qrId: INVALID_QR_HISTORY_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
      await expectStoredSnapshotMatches(historyId, scanResult);
    });
  });

  describe('online lookup', () => {
    it.each(['valid', 'expired', 'revoked'] as const)(
      'maps %s to the same status with rider details and the emergency contact',
      async (tagStatus) => {
        const { historyId, scanResult } = await runVerifyScan(
          createStubApiClient(lookupAnswers(tagStatus)),
        );

        expect(scanResult).toEqual({
          status: tagStatus,
          source: 'online',
          qrId: SCANNED_QR_ID,
          riderName: RIDER_NAME,
          clubName: CLUB_NAME,
          emergencyContact: EMERGENCY_CONTACT,
          scannedAt: SCAN_TIME.toISOString(),
        });
        await expectStoredSnapshotMatches(historyId, scanResult);
      },
    );

    it('leaves the emergency contact out when the rider has none', async () => {
      const { scanResult } = await runVerifyScan(
        createStubApiClient(lookupAnswers('valid', { emergencyContact: undefined })),
      );

      expect(scanResult.status).toBe('valid');
      expect(scanResult).not.toHaveProperty('emergencyContact');
    });

    it('looks up the trimmed, lowercased QR ID', async () => {
      const apiClient = createStubApiClient(lookupAnswers('valid'));

      const { scanResult } = await runVerifyScan(apiClient, {
        rawPayload: ` ${SCANNED_QR_ID.toUpperCase()}\n`,
      });

      expect(apiClient.lookupTag).toHaveBeenCalledWith(
        { qrId: SCANNED_QR_ID },
        TEST_CREDENTIALS,
        undefined,
      );
      expect(scanResult.qrId).toBe(SCANNED_QR_ID);
    });

    it('passes the abort signal to the lookup', async () => {
      const apiClient = createStubApiClient(lookupAnswers('valid'));
      const abortController = new AbortController();

      await runVerifyScan(apiClient, { signal: abortController.signal });

      expect(apiClient.lookupTag).toHaveBeenCalledWith(
        { qrId: SCANNED_QR_ID },
        TEST_CREDENTIALS,
        abortController.signal,
      );
    });

    it.each(['cancelled', 'VALID', ''])(
      'maps the unrecognised status "%s" to Unable to verify with no personal data',
      async (tagStatus) => {
        const { historyId, scanResult } = await runVerifyScan(
          createStubApiClient(lookupAnswers(tagStatus)),
        );

        expect(scanResult).toEqual({
          status: 'unable_to_verify',
          reason: 'unrecognised_status',
          source: 'online',
          qrId: SCANNED_QR_ID,
          scannedAt: SCAN_TIME.toISOString(),
        });
        await expectStoredSnapshotMatches(historyId, scanResult);
      },
    );

    it.each(REASON_CASES)('maps %s with reason %s to tagReason', async (tagStatus, reason) => {
      const { historyId, scanResult } = await runVerifyScan(
        createStubApiClient(lookupAnswers(tagStatus, { reason })),
      );

      expect(scanResult).toEqual({
        status: tagStatus,
        tagReason: reason,
        source: 'online',
        qrId: SCANNED_QR_ID,
        riderName: RIDER_NAME,
        clubName: CLUB_NAME,
        emergencyContact: EMERGENCY_CONTACT,
        scannedAt: SCAN_TIME.toISOString(),
      });
      await expectStoredSnapshotMatches(historyId, scanResult);
    });

    it.each(['expired', 'revoked'] as const)(
      'keeps the %s status and drops an unknown reason (generic line)',
      async (tagStatus) => {
        const { scanResult } = await runVerifyScan(
          createStubApiClient(lookupAnswers(tagStatus, { reason: UNKNOWN_WIRE_REASON })),
        );

        expect(scanResult.status).toBe(tagStatus);
        expect(scanResult).not.toHaveProperty('tagReason');
        expect(scanResult.riderName).toBe(RIDER_NAME);
      },
    );

    it('lets tag_status drive the status when the reason disagrees with it', async () => {
      const { scanResult } = await runVerifyScan(
        createStubApiClient(lookupAnswers('valid', { reason: 'tag_revoked' })),
      );

      expect(scanResult.status).toBe('valid');
      expect(scanResult).not.toHaveProperty('tagReason');
    });

    it('fails safe on an unknown tag_status even when the reason is known', async () => {
      const { scanResult } = await runVerifyScan(
        createStubApiClient(lookupAnswers('cancelled', { reason: 'tag_revoked' })),
      );

      expect(scanResult).toEqual({
        status: 'unable_to_verify',
        reason: 'unrecognised_status',
        source: 'online',
        qrId: SCANNED_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
    });

    it('maps a 404 tag_not_found to Invalid QR (tag not found), never reading the roster', async () => {
      // The roster holds the tag: a fallback would wrongly show the rider.
      await storeRoster([rosterRider('valid')]);

      const { historyId, scanResult } = await runVerifyScan(
        createStubApiClient(lookupFailsWith(new TagNotFoundError(404))),
      );

      expect(scanResult).toEqual({
        status: 'invalid_qr',
        invalidQrCause: 'tag_not_found',
        qrId: INVALID_QR_HISTORY_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
      expectNoPersonalData(scanResult);
      await expectStoredSnapshotMatches(historyId, scanResult);
      expect(await getById(historyId)).toMatchObject({ qrId: '', status: 'invalid_qr' });
    });
  });

  describe('inactive club', () => {
    it('maps a 403 club-inactive to Unable to verify (club inactive), never the roster, never a wipe', async () => {
      // The roster holds the tag: using it would show a rider for an inactive club.
      await storeRoster([rosterRider('valid')]);

      const { historyId, scanResult } = await runVerifyScan(
        createStubApiClient(lookupFailsWith(new ClubInactiveError('lookup', 403))),
      );

      expect(scanResult).toEqual({
        status: 'unable_to_verify',
        reason: 'club_inactive',
        source: 'online',
        qrId: SCANNED_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
      await expectStoredSnapshotMatches(historyId, scanResult);
    });
  });

  describe.each(FALLBACK_ERRORS)('offline fallback after %s', (_errorDescription, createError) => {
    const failingApiClient = () => createStubApiClient(lookupFailsWith(createError()));

    it('returns Unable to verify (no roster) when no roster was synced', async () => {
      const { scanResult } = await runVerifyScan(failingApiClient());

      expect(scanResult).toEqual({
        status: 'unable_to_verify',
        reason: 'no_roster',
        source: 'offline',
        qrId: SCANNED_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
    });

    it('returns Unable to verify (roster expired) when valid_until has passed', async () => {
      await storeRoster([rosterRider('valid')], new Date(SCAN_TIME.getTime() - 1).toISOString());

      const { scanResult } = await runVerifyScan(failingApiClient());

      expect(scanResult).toMatchObject({ status: 'unable_to_verify', reason: 'roster_expired' });
      expectNoPersonalData(scanResult);
    });

    it('returns Unable to verify (unknown tag) when the tag is not in the roster', async () => {
      await storeRoster([rosterRider('valid')]);

      const { scanResult } = await runVerifyScan(failingApiClient(), { rawPayload: OTHER_QR_ID });

      expect(scanResult).toEqual({
        status: 'unable_to_verify',
        reason: 'unknown_tag',
        source: 'offline',
        qrId: OTHER_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
    });

    it.each(['valid', 'expired', 'revoked'] as const)(
      'maps a roster %s tag with the roster snapshot',
      async (tagStatus) => {
        await storeRoster([rosterRider(tagStatus)]);

        const { historyId, scanResult } = await runVerifyScan(failingApiClient());

        expect(scanResult).toEqual({
          status: tagStatus,
          source: 'offline',
          qrId: SCANNED_QR_ID,
          riderName: RIDER_NAME,
          clubName: CLUB_NAME,
          emergencyContact: EMERGENCY_CONTACT,
          membershipValidUntil: MEMBERSHIP_VALID_UNTIL,
          rosterSyncedAt: ROSTER_SYNCED_AT,
          scannedAt: SCAN_TIME.toISOString(),
        });
        await expectStoredSnapshotMatches(historyId, scanResult);
      },
    );

    it.each(REASON_CASES)(
      'maps a roster %s row with reason %s to tagReason',
      async (tagStatus, reason) => {
        await storeRoster([rosterRider(tagStatus, reason)]);

        const { historyId, scanResult } = await runVerifyScan(failingApiClient());

        expect(scanResult).toEqual({
          status: tagStatus,
          tagReason: reason,
          source: 'offline',
          qrId: SCANNED_QR_ID,
          riderName: RIDER_NAME,
          clubName: CLUB_NAME,
          emergencyContact: EMERGENCY_CONTACT,
          membershipValidUntil: MEMBERSHIP_VALID_UNTIL,
          rosterSyncedAt: ROSTER_SYNCED_AT,
          scannedAt: SCAN_TIME.toISOString(),
        });
        await expectStoredSnapshotMatches(historyId, scanResult);
      },
    );

    it('keeps the status and drops an unknown roster reason', async () => {
      await storeRoster([rosterRider('revoked', UNKNOWN_WIRE_REASON)]);

      const { scanResult } = await runVerifyScan(failingApiClient());

      expect(scanResult.status).toBe('revoked');
      expect(scanResult).not.toHaveProperty('tagReason');
    });

    it('maps an unrecognised roster status to Unable to verify with no personal data', async () => {
      await storeRoster([rosterRider('cancelled')]);

      const { historyId, scanResult } = await runVerifyScan(failingApiClient());

      expect(scanResult).toEqual({
        status: 'unable_to_verify',
        reason: 'unrecognised_status',
        source: 'offline',
        qrId: SCANNED_QR_ID,
        scannedAt: SCAN_TIME.toISOString(),
      });
      await expectStoredSnapshotMatches(historyId, scanResult);
    });
  });

  describe('roster expiry at scan time', () => {
    const offlineApiClient = () =>
      createStubApiClient(lookupFailsWith(new NetworkError('lookup', 'connection_failed')));

    it('uses the roster until valid_until and refuses it from that instant on', async () => {
      const validUntil = new Date(SCAN_TIME.getTime() + 60_000);
      await storeRoster([rosterRider('valid')], validUntil.toISOString());

      const beforeExpiry = await runVerifyScan(offlineApiClient(), {
        now: () => new Date(validUntil.getTime() - 1),
      });
      const atExpiry = await runVerifyScan(offlineApiClient(), { now: () => validUntil });

      expect(beforeExpiry.scanResult.status).toBe('valid');
      expect(atExpiry.scanResult).toMatchObject({
        status: 'unable_to_verify',
        reason: 'roster_expired',
      });
      expectNoPersonalData(atExpiry.scanResult);
    });

    it('treats an unparseable valid_until as expired', async () => {
      await storeRoster([rosterRider('valid')], 'not-a-date');

      const { scanResult } = await runVerifyScan(offlineApiClient());

      expect(scanResult).toMatchObject({ status: 'unable_to_verify', reason: 'roster_expired' });
    });
  });

  describe('previously scanned today', () => {
    it('is unset on the first scan and set to the earlier scan time on a repeat', async () => {
      const apiClient = createStubApiClient(lookupAnswers('valid'));
      const firstScanTime = new Date(SCAN_TIME.getTime() - 60_000);

      const firstScan = await runVerifyScan(apiClient, { now: () => firstScanTime });
      const repeatScan = await runVerifyScan(apiClient);

      expect(firstScan.scanResult).not.toHaveProperty('previouslyScannedAt');
      expect(repeatScan.scanResult.previouslyScannedAt).toBe(firstScanTime.toISOString());
    });

    it('ignores scans from an earlier day and scans of other tags', async () => {
      await insertScanSnapshot({
        id: 'yesterday',
        qrId: SCANNED_QR_ID,
        status: 'valid',
        scannedAt: YESTERDAY_EVENING.toISOString(),
      });
      await insertScanSnapshot({
        id: 'other-tag-today',
        qrId: OTHER_QR_ID,
        status: 'valid',
        scannedAt: SCAN_TIME.toISOString(),
      });

      const { scanResult } = await runVerifyScan(createStubApiClient(lookupAnswers('valid')));

      expect(scanResult).not.toHaveProperty('previouslyScannedAt');
    });

    it('counts earlier Unable to verify scans of the same tag', async () => {
      const firstScanTime = new Date(SCAN_TIME.getTime() - 5_000);
      await runVerifyScan(
        createStubApiClient(lookupFailsWith(new ClubInactiveError('lookup', 403))),
        { now: () => firstScanTime },
      );

      const { scanResult } = await runVerifyScan(createStubApiClient(lookupAnswers('valid')));

      expect(scanResult.previouslyScannedAt).toBe(firstScanTime.toISOString());
    });
  });

  describe('history write', () => {
    it('stores one row per scan with a unique id', async () => {
      const apiClient = createStubApiClient(lookupAnswers('valid'));

      const firstScan = await runVerifyScan(apiClient);
      const secondScan = await runVerifyScan(apiClient);

      expect(firstScan.historyId).not.toBe(secondScan.historyId);
      expect((await listToday(SCAN_TIME)).map((entry) => entry.id).sort()).toEqual(
        [firstScan.historyId, secondScan.historyId].sort(),
      );
    });

    it('writes nothing and throws StaleScanSessionError when the session changed mid-scan', async () => {
      await expect(
        runVerifyScan(createStubApiClient(lookupAnswers('valid')), {
          isSessionCurrent: () => false,
        }),
      ).rejects.toBeInstanceOf(StaleScanSessionError);
      await expectNothingStored();
    });

    it('checks the session after the lookup has finished', async () => {
      let isSessionCurrent = true;
      const apiClient = createStubApiClient(async () => {
        isSessionCurrent = false;
        return lookupAnswers('valid')();
      });

      await expect(
        runVerifyScan(apiClient, { isSessionCurrent: () => isSessionCurrent }),
      ).rejects.toBeInstanceOf(StaleScanSessionError);
      await expectNothingStored();
    });
  });

  describe('errors that are rethrown with nothing stored', () => {
    beforeEach(async () => {
      // A usable roster proves that none of these errors falls back to it.
      await storeRoster([rosterRider('valid')]);
    });

    it.each([
      ['DeviceRevokedError', new DeviceRevokedError('lookup', 401)],
      ['RequestCancelledError', new RequestCancelledError('lookup')],
      ['an unexpected error', new Error('unexpected')],
    ])('rethrows %s', async (_errorDescription, lookupError) => {
      await expect(runVerifyScan(createStubApiClient(lookupFailsWith(lookupError)))).rejects.toBe(
        lookupError,
      );
      await expectNothingStored();
    });
  });

  describe('logging', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('never logs the QR ID or personal data', async () => {
      const infoSpy = jest.spyOn(logger, 'info');
      const warnSpy = jest.spyOn(logger, 'warn');
      await storeRoster([rosterRider('cancelled')]);

      await runVerifyScan(createStubApiClient(lookupAnswers('valid')));
      await runVerifyScan(createStubApiClient(lookupAnswers('cancelled')));
      await runVerifyScan(
        createStubApiClient(lookupFailsWith(new NetworkError('lookup', 'timeout'))),
      );

      const loggedText = JSON.stringify([...infoSpy.mock.calls, ...warnSpy.mock.calls]);
      expect(loggedText).toContain('scan.verified');
      for (const personalValue of [
        SCANNED_QR_ID,
        RIDER_NAME,
        CLUB_NAME,
        EMERGENCY_CONTACT.name,
        EMERGENCY_CONTACT.phone,
      ]) {
        expect(loggedText).not.toContain(personalValue);
      }
    });

    it('logs only constant codes, never the wire reason text', async () => {
      const infoSpy = jest.spyOn(logger, 'info');
      const warnSpy = jest.spyOn(logger, 'warn');
      await storeRoster([rosterRider('revoked', UNKNOWN_WIRE_REASON)]);

      await runVerifyScan(
        createStubApiClient(lookupAnswers('revoked', { reason: UNKNOWN_WIRE_REASON })),
      );
      await runVerifyScan(
        createStubApiClient(lookupAnswers('cancelled', { reason: UNKNOWN_WIRE_REASON })),
      );
      await runVerifyScan(
        createStubApiClient(lookupFailsWith(new NetworkError('lookup', 'timeout'))),
      );
      for (const [, tagReason] of REASON_CASES) {
        await runVerifyScan(createStubApiClient(lookupAnswers('revoked', { reason: tagReason })));
      }

      const loggedText = JSON.stringify([...infoSpy.mock.calls, ...warnSpy.mock.calls]);
      expect(loggedText).toContain('scan.verified');
      expect(loggedText).not.toContain(UNKNOWN_WIRE_REASON);
      for (const [, tagReason] of REASON_CASES) {
        expect(loggedText).not.toContain(tagReason);
      }
    });
  });
});
