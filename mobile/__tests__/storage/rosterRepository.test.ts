import type { RosterEntry } from '../../src/domain/types';
import {
  closeDatabase,
  DATABASE_FILE_NAME,
  openEncryptedDatabase,
} from '../../src/storage/database';
import {
  clearRoster,
  findByHash,
  getRosterMeta,
  replaceRoster,
} from '../../src/storage/rosterRepository';
import { sqliteAdapter } from '../../test-support/sqliteBetterSqlite3Adapter';

const OLD_ROSTER: RosterEntry[] = [
  {
    qrIdHash: 'a'.repeat(64),
    riderName: 'Rider A',
    clubName: 'Club A',
    tagStatus: 'valid',
    emergencyContact: { name: 'Contact A', phone: '+15550000001' },
    membershipValidUntil: '2027-03-31',
  },
  { qrIdHash: 'b'.repeat(64), riderName: 'Rider B', clubName: 'Club A', tagStatus: 'expired' },
];
const OLD_META = {
  validUntil: '2026-12-20T00:00:00.000Z',
  syncedAt: '2026-12-15T08:00:00.000Z',
  clubName: 'Club A',
};
const NEW_ROSTER: RosterEntry[] = [
  { qrIdHash: 'c'.repeat(64), riderName: 'Rider C', clubName: 'Club A', tagStatus: 'revoked' },
];
const NEW_META = { validUntil: '2026-12-21T00:00:00.000Z', syncedAt: '2026-12-16T08:00:00.000Z' };

describe('rosterRepository', () => {
  beforeEach(async () => {
    await openEncryptedDatabase();
  });

  afterEach(async () => {
    await closeDatabase();
  });

  it('finds entries by hash with their optional fields', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);

    expect(await findByHash(OLD_ROSTER[0].qrIdHash)).toEqual(OLD_ROSTER[0]);
    const entryWithoutContact = await findByHash(OLD_ROSTER[1].qrIdHash);
    expect(entryWithoutContact).toEqual(OLD_ROSTER[1]);
    expect(entryWithoutContact?.emergencyContact).toBeUndefined();
    expect(await findByHash('f'.repeat(64))).toBeNull();
  });

  it('round-trips the reason and reads a missing reason back as undefined', async () => {
    const entryWithReason: RosterEntry = { ...NEW_ROSTER[0], reason: 'membership_lapsed' };
    const entryWithoutReason: RosterEntry = {
      qrIdHash: 'd'.repeat(64),
      riderName: 'Rider D',
      clubName: 'Club A',
      tagStatus: 'valid',
    };

    await replaceRoster([entryWithReason, entryWithoutReason], NEW_META);

    expect(await findByHash(entryWithReason.qrIdHash)).toEqual(entryWithReason);
    const readBack = await findByHash(entryWithoutReason.qrIdHash);
    expect(readBack?.reason).toBeUndefined();
    expect(readBack).toEqual(entryWithoutReason);
  });

  it('returns null meta before any sync, then the stored meta', async () => {
    expect(await getRosterMeta()).toBeNull();

    await replaceRoster(OLD_ROSTER, OLD_META);
    expect(await getRosterMeta()).toEqual(OLD_META);

    await replaceRoster(NEW_ROSTER, NEW_META);
    const newMeta = await getRosterMeta();
    expect(newMeta).toEqual(NEW_META);
    expect(newMeta?.clubName).toBeUndefined();
  });

  it('replaces the whole roster, dropping entries missing from the new one', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);

    await replaceRoster(NEW_ROSTER, NEW_META);

    expect(await findByHash(OLD_ROSTER[0].qrIdHash)).toBeNull();
    expect(await findByHash(NEW_ROSTER[0].qrIdHash)).toEqual(NEW_ROSTER[0]);
  });

  it('keeps the old roster and meta intact when an insert fails mid-swap', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);
    const duplicateHashRoster = [...NEW_ROSTER, { ...NEW_ROSTER[0], riderName: 'Duplicate' }];

    await expect(replaceRoster(duplicateHashRoster, NEW_META)).rejects.toThrow(/UNIQUE/);

    expect(await findByHash(OLD_ROSTER[0].qrIdHash)).toEqual(OLD_ROSTER[0]);
    expect(await findByHash(OLD_ROSTER[1].qrIdHash)).toEqual(OLD_ROSTER[1]);
    expect(await findByHash(NEW_ROSTER[0].qrIdHash)).toBeNull();
    expect(await getRosterMeta()).toEqual(OLD_META);

    // The connection is not left inside a transaction.
    await replaceRoster(NEW_ROSTER, NEW_META);
    expect(await findByHash(NEW_ROSTER[0].qrIdHash)).toEqual(NEW_ROSTER[0]);
  });

  it('finalizes the insert statement after a successful and a failed swap', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);
    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_FILE_NAME)).toBe(0);

    const duplicateHashRoster = [...NEW_ROSTER, { ...NEW_ROSTER[0], riderName: 'Duplicate' }];
    await expect(replaceRoster(duplicateHashRoster, NEW_META)).rejects.toThrow(/UNIQUE/);

    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_FILE_NAME)).toBe(0);
  });

  it('does not let a concurrent lookup see a half-replaced roster', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);

    const [, lookupDuringSwap] = await Promise.all([
      replaceRoster([...OLD_ROSTER, ...NEW_ROSTER], NEW_META),
      findByHash(OLD_ROSTER[1].qrIdHash),
    ]);

    expect(lookupDuringSwap).toEqual(OLD_ROSTER[1]);
  });

  it('clearRoster removes entries and meta', async () => {
    await replaceRoster(OLD_ROSTER, OLD_META);

    await clearRoster();

    expect(await findByHash(OLD_ROSTER[0].qrIdHash)).toBeNull();
    expect(await getRosterMeta()).toBeNull();
  });
});
