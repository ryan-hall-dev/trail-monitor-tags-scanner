import type { HistoryEntry } from '../../src/domain/types';
import { closeDatabase, openEncryptedDatabase } from '../../src/storage/database';
import {
  clearAllHistory,
  clearBefore,
  findLatestTodayByQrId,
  getById,
  getTodayStats,
  insertScanSnapshot,
  listToday,
} from '../../src/storage/historyRepository';

// Local-time constructors build instants in the device time zone, which jest.config.js pins to
// Europe/London (clocks go forward at 01:00 on 2026-03-29).
const YESTERDAY_LATE = new Date(2026, 11, 14, 23, 59, 30);
const TODAY_JUST_AFTER_MIDNIGHT = new Date(2026, 11, 15, 0, 0, 10);
const TODAY_MORNING = new Date(2026, 11, 15, 9, 30, 0);
const TODAY_NOON = new Date(2026, 11, 15, 12, 0, 0);
const START_OF_TODAY = new Date(2026, 11, 15, 0, 0, 0);

const FIRST_QR_ID = '1'.repeat(64);
const SECOND_QR_ID = '2'.repeat(64);

function buildHistoryEntry(
  id: string,
  scannedAt: Date,
  overrides: Partial<HistoryEntry> = {},
): HistoryEntry {
  return {
    id,
    scannedAt: scannedAt.toISOString(),
    qrId: FIRST_QR_ID,
    status: 'valid',
    ...overrides,
  };
}

const FULL_SNAPSHOT: HistoryEntry = {
  id: 'scan-full',
  scannedAt: TODAY_MORNING.toISOString(),
  qrId: FIRST_QR_ID,
  status: 'expired',
  source: 'offline',
  riderName: 'Rider A',
  clubName: 'Club A',
  emergencyContact: { name: 'Contact A', phone: '+15550000001' },
  membershipValidUntil: '2026-11-30',
  rosterSyncedAt: '2026-12-15T06:00:00.000Z',
};

describe('historyRepository', () => {
  beforeEach(async () => {
    await openEncryptedDatabase();
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('runs with the time zone pinned to Europe/London', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/London');
    expect(new Date(2026, 0, 15, 12, 0, 0).getTimezoneOffset()).toBe(0);
    expect(new Date(2026, 6, 15, 12, 0, 0).getTimezoneOffset()).toBe(-60);
  });

  it('round-trips a full snapshot by id', async () => {
    await insertScanSnapshot(FULL_SNAPSHOT);

    expect(await getById(FULL_SNAPSHOT.id)).toEqual(FULL_SNAPSHOT);
    expect(await getById('missing-id')).toBeNull();
  });

  it('round-trips an unable-to-verify snapshot without personal data', async () => {
    const unableToVerify = buildHistoryEntry('scan-unknown', TODAY_MORNING, {
      status: 'unable_to_verify',
      reason: 'unknown_tag',
      source: 'online',
    });

    await insertScanSnapshot(unableToVerify);

    const storedEntry = await getById(unableToVerify.id);
    expect(storedEntry).toEqual(unableToVerify);
    expect(storedEntry?.riderName).toBeUndefined();
    expect(storedEntry?.emergencyContact).toBeUndefined();
  });

  it.each(['unable_to_verify', 'invalid_qr'] as const)(
    'refuses to store personal data when the status is %s',
    async (statusWithoutRider) => {
      const personalDataFields: Partial<HistoryEntry>[] = [
        { riderName: 'Rider A' },
        { clubName: 'Club A' },
        { emergencyContact: { name: 'Contact A', phone: '+15550000001' } },
        { membershipValidUntil: '2026-11-30' },
      ];
      for (const [fieldIndex, personalDataField] of personalDataFields.entries()) {
        const entryWithPersonalData = buildHistoryEntry(`pii-${fieldIndex}`, TODAY_MORNING, {
          status: statusWithoutRider,
          ...personalDataField,
        });

        await expect(insertScanSnapshot(entryWithPersonalData)).rejects.toThrow(/CHECK/);
      }
      expect(await listToday(TODAY_NOON)).toEqual([]);
    },
  );

  it('rejects an entry with an invalid timestamp', async () => {
    await expect(insertScanSnapshot({ ...FULL_SNAPSHOT, scannedAt: 'not-a-date' })).rejects.toThrow(
      /invalid scannedAt/,
    );
  });

  it('lists only the local day of "now", newest first, across midnight', async () => {
    await insertScanSnapshot(buildHistoryEntry('yesterday', YESTERDAY_LATE));
    await insertScanSnapshot(buildHistoryEntry('morning', TODAY_MORNING));
    await insertScanSnapshot(buildHistoryEntry('after-midnight', TODAY_JUST_AFTER_MIDNIGHT));
    await insertScanSnapshot(buildHistoryEntry('noon', TODAY_NOON));

    const todayIds = (await listToday(TODAY_NOON)).map((entry) => entry.id);
    expect(todayIds).toEqual(['noon', 'morning', 'after-midnight']);

    const yesterdayIds = (await listToday(YESTERDAY_LATE)).map((entry) => entry.id);
    expect(yesterdayIds).toEqual(['yesterday']);
  });

  it('finds the latest scan of a QR ID today only', async () => {
    await insertScanSnapshot(buildHistoryEntry('yesterday', YESTERDAY_LATE));
    expect(await findLatestTodayByQrId(FIRST_QR_ID, TODAY_MORNING)).toBeNull();

    await insertScanSnapshot(buildHistoryEntry('after-midnight', TODAY_JUST_AFTER_MIDNIGHT));
    await insertScanSnapshot(buildHistoryEntry('noon', TODAY_NOON));
    await insertScanSnapshot(buildHistoryEntry('other-tag', TODAY_NOON, { qrId: SECOND_QR_ID }));

    expect((await findLatestTodayByQrId(FIRST_QR_ID, TODAY_NOON))?.id).toBe('noon');
    expect((await findLatestTodayByQrId(SECOND_QR_ID, TODAY_NOON))?.id).toBe('other-tag');
    expect(await findLatestTodayByQrId('3'.repeat(64), TODAY_NOON)).toBeNull();
  });

  it('counts today’s scans per status, with zeroes for unused statuses', async () => {
    await insertScanSnapshot(buildHistoryEntry('yesterday', YESTERDAY_LATE, { status: 'revoked' }));
    await insertScanSnapshot(buildHistoryEntry('valid-1', TODAY_MORNING));
    await insertScanSnapshot(buildHistoryEntry('valid-2', TODAY_NOON));
    await insertScanSnapshot(
      buildHistoryEntry('invalid', TODAY_NOON, { status: 'invalid_qr', qrId: 'not-hex' }),
    );

    expect(await getTodayStats(TODAY_NOON)).toEqual({
      totalScanCount: 3,
      scanCountByStatus: {
        valid: 2,
        expired: 0,
        revoked: 0,
        unable_to_verify: 0,
        invalid_qr: 1,
      },
      uniqueRiderCount: 1,
    });
  });

  it('counts unique riders today from Valid, Expired and Revoked scans only', async () => {
    const THIRD_QR_ID = '3'.repeat(64);
    await insertScanSnapshot(buildHistoryEntry('yesterday', YESTERDAY_LATE, { qrId: THIRD_QR_ID }));
    await insertScanSnapshot(buildHistoryEntry('first-valid', TODAY_MORNING));
    await insertScanSnapshot(buildHistoryEntry('first-again', TODAY_NOON, { status: 'expired' }));
    await insertScanSnapshot(
      buildHistoryEntry('second-revoked', TODAY_NOON, { qrId: SECOND_QR_ID, status: 'revoked' }),
    );
    await insertScanSnapshot(
      buildHistoryEntry('unable', TODAY_NOON, {
        qrId: THIRD_QR_ID,
        status: 'unable_to_verify',
        reason: 'unknown_tag',
      }),
    );
    await insertScanSnapshot(
      buildHistoryEntry('invalid', TODAY_NOON, { qrId: 'not-hex', status: 'invalid_qr' }),
    );

    const todayStats = await getTodayStats(TODAY_NOON);

    expect(todayStats.totalScanCount).toBe(5);
    expect(todayStats.uniqueRiderCount).toBe(2);
  });

  it('returns all-zero stats for an empty day', async () => {
    const emptyStats = await getTodayStats(TODAY_NOON);

    expect(emptyStats.totalScanCount).toBe(0);
    expect(emptyStats.uniqueRiderCount).toBe(0);
    expect(Object.values(emptyStats.scanCountByStatus)).toEqual([0, 0, 0, 0, 0]);
  });

  it('midnight clear removes earlier days and keeps today', async () => {
    await insertScanSnapshot(buildHistoryEntry('yesterday', YESTERDAY_LATE));
    await insertScanSnapshot(buildHistoryEntry('after-midnight', TODAY_JUST_AFTER_MIDNIGHT));

    await clearBefore(START_OF_TODAY);

    expect(await getById('yesterday')).toBeNull();
    expect(await getById('after-midnight')).not.toBeNull();
  });

  describe('on the 2026-03-29 clock change (01:00 GMT -> 02:00 BST)', () => {
    const CLOCK_CHANGE_DAY_EARLY = new Date(2026, 2, 29, 0, 30, 0);
    const CLOCK_CHANGE_DAY_LATE = new Date(2026, 2, 29, 23, 30, 0);
    const CLOCK_CHANGE_DAY_NOON = new Date(2026, 2, 29, 12, 0, 0);
    const LAST_SECOND_BEFORE_CLOCK_CHANGE_DAY = new Date(2026, 2, 28, 23, 59, 59);
    const FIRST_SECOND_OF_CLOCK_CHANGE_DAY = new Date(2026, 2, 29, 0, 0, 0);
    const LAST_SECOND_OF_CLOCK_CHANGE_DAY = new Date(2026, 2, 29, 23, 59, 59);
    const FIRST_SECOND_AFTER_CLOCK_CHANGE_DAY = new Date(2026, 2, 30, 0, 0, 0);

    it('puts 00:30 GMT and 23:30 BST scans on the same local day', async () => {
      expect(CLOCK_CHANGE_DAY_EARLY.toISOString()).toBe('2026-03-29T00:30:00.000Z');
      expect(CLOCK_CHANGE_DAY_LATE.toISOString()).toBe('2026-03-29T22:30:00.000Z');

      await insertScanSnapshot(buildHistoryEntry('early', CLOCK_CHANGE_DAY_EARLY));
      await insertScanSnapshot(buildHistoryEntry('late', CLOCK_CHANGE_DAY_LATE));

      for (const now of [CLOCK_CHANGE_DAY_EARLY, CLOCK_CHANGE_DAY_NOON, CLOCK_CHANGE_DAY_LATE]) {
        expect((await listToday(now)).map((entry) => entry.id)).toEqual(['late', 'early']);
        expect((await getTodayStats(now)).totalScanCount).toBe(2);
      }
    });

    it('splits days at local midnight on both sides of the clock change', async () => {
      // BST midnight is 23:00 UTC of the previous UTC day.
      expect(FIRST_SECOND_AFTER_CLOCK_CHANGE_DAY.toISOString()).toBe('2026-03-29T23:00:00.000Z');
      await insertScanSnapshot(
        buildHistoryEntry('day-before', LAST_SECOND_BEFORE_CLOCK_CHANGE_DAY),
      );
      await insertScanSnapshot(buildHistoryEntry('day-start', FIRST_SECOND_OF_CLOCK_CHANGE_DAY));
      await insertScanSnapshot(buildHistoryEntry('day-end', LAST_SECOND_OF_CLOCK_CHANGE_DAY));
      await insertScanSnapshot(buildHistoryEntry('day-after', FIRST_SECOND_AFTER_CLOCK_CHANGE_DAY));

      const idsOn = async (now: Date) => (await listToday(now)).map((entry) => entry.id);
      expect(await idsOn(LAST_SECOND_BEFORE_CLOCK_CHANGE_DAY)).toEqual(['day-before']);
      expect(await idsOn(CLOCK_CHANGE_DAY_NOON)).toEqual(['day-end', 'day-start']);
      expect(await idsOn(FIRST_SECOND_AFTER_CLOCK_CHANGE_DAY)).toEqual(['day-after']);

      await clearBefore(FIRST_SECOND_AFTER_CLOCK_CHANGE_DAY);
      expect(await getById('day-end')).toBeNull();
      expect(await getById('day-after')).not.toBeNull();
    });
  });

  it('clearAllHistory removes every row', async () => {
    await insertScanSnapshot(buildHistoryEntry('morning', TODAY_MORNING));

    await clearAllHistory();

    expect(await listToday(TODAY_NOON)).toEqual([]);
  });
});
