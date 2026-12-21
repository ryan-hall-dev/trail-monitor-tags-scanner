import type { RosterEntry } from '../../src/domain/types';
import {
  closeDatabase,
  DATABASE_FILE_NAME,
  openEncryptedDatabase,
} from '../../src/storage/database';
import {
  clearRoster,
  findByHash,
  findByInventoryNumber,
  getRosterMeta,
  replaceRoster,
  searchByRiderName,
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

  describe('inventory numbers and rider search', () => {
    function riderEntry(
      hashCharacter: string,
      riderName: string,
      clubName: string,
      inventoryNumber?: string,
    ): RosterEntry {
      return {
        qrIdHash: hashCharacter.repeat(64),
        riderName,
        clubName,
        tagStatus: 'valid',
        ...(inventoryNumber === undefined ? {} : { inventoryNumber }),
      };
    }

    it('round-trips the inventory number and reads a missing one back as undefined', async () => {
      const numbered = riderEntry('a', 'Rider A', 'Club A', 'TM-00000001');
      const unnumbered = riderEntry('b', 'Rider B', 'Club A');

      await replaceRoster([numbered, unnumbered], NEW_META);

      expect(await findByHash(numbered.qrIdHash)).toEqual(numbered);
      expect((await findByHash(unnumbered.qrIdHash))?.inventoryNumber).toBeUndefined();
    });

    it('finds an entry by exact inventory number, trimmed and with the TM- prefix in any case', async () => {
      const numbered = riderEntry('a', 'Rider A', 'Club A', 'TM-00000001');
      await replaceRoster(
        [numbered, riderEntry('b', 'Rider B', 'Club A', 'TM-00000010')],
        NEW_META,
      );

      expect(await findByInventoryNumber('TM-00000001')).toEqual(numbered);
      expect(await findByInventoryNumber('  tm-00000001 ')).toEqual(numbered);
      expect(await findByInventoryNumber('Tm-00000001')).toEqual(numbered);
    });

    it('matches the inventory number fully case-insensitively, whatever case is stored', async () => {
      const lowercaseStored = riderEntry('a', 'Rider A', 'Club A', 'tm-00ab00cd');
      await replaceRoster([lowercaseStored], NEW_META);

      expect(await findByInventoryNumber('TM-00AB00CD')).toEqual(lowercaseStored);
      expect(await findByInventoryNumber(' Tm-00aB00Cd ')).toEqual(lowercaseStored);
    });

    it('returns undefined for unknown, partial, blank or number-less lookups', async () => {
      await replaceRoster(
        [riderEntry('a', 'Rider A', 'Club A', 'TM-00000001'), riderEntry('b', 'Rider B', 'Club A')],
        NEW_META,
      );

      expect(await findByInventoryNumber('TM-00000002')).toBeUndefined();
      expect(await findByInventoryNumber('TM-0000000')).toBeUndefined();
      expect(await findByInventoryNumber('TM-%')).toBeUndefined();
      expect(await findByInventoryNumber('   ')).toBeUndefined();
    });

    it('searches rider names by case-insensitive substring, ordered by name then club', async () => {
      await replaceRoster(
        [
          riderEntry('a', 'Rowan Ashcombe', 'Pine Club'),
          riderEntry('b', 'Rowan Ashcombe', 'Alder Club'),
          riderEntry('c', 'Barnaby Ash', 'Club A'),
          riderEntry('d', 'Someone Else', 'Club A'),
        ],
        NEW_META,
      );

      const matches = await searchByRiderName('  ASH ');

      expect(matches.map((match) => [match.riderName, match.clubName])).toEqual([
        ['Barnaby Ash', 'Club A'],
        ['Rowan Ashcombe', 'Alder Club'],
        ['Rowan Ashcombe', 'Pine Club'],
      ]);
      expect(await searchByRiderName('nobody')).toEqual([]);
    });

    it('treats LIKE wildcards and the escape character in the query as plain text', async () => {
      await replaceRoster(
        [
          riderEntry('a', '100% Rider', 'Club A'),
          riderEntry('b', 'Under_score', 'Club A'),
          riderEntry('c', 'Back\\slash', 'Club A'),
          riderEntry('d', 'Plain Name', 'Club A'),
        ],
        NEW_META,
      );

      expect((await searchByRiderName('%')).map((match) => match.riderName)).toEqual([
        '100% Rider',
      ]);
      expect((await searchByRiderName('_')).map((match) => match.riderName)).toEqual([
        'Under_score',
      ]);
      expect((await searchByRiderName('\\')).map((match) => match.riderName)).toEqual([
        'Back\\slash',
      ]);
      expect(await searchByRiderName("x' OR '1'='1")).toEqual([]);
    });

    it('limits results (default 20, or the given limit) and rejects a bad limit', async () => {
      const manyRiders = Array.from({ length: 25 }, (_unused, index) =>
        riderEntry(
          index.toString(16).padStart(2, '0')[1],
          `Rider ${String(index).padStart(2, '0')}`,
          `Club ${index}`,
        ),
      );
      await replaceRoster(
        manyRiders.map((rider, index) => ({ ...rider, qrIdHash: String(index).padStart(64, '0') })),
        NEW_META,
      );

      expect(await searchByRiderName('Rider')).toHaveLength(20);
      expect((await searchByRiderName('Rider', 3)).map((match) => match.riderName)).toEqual([
        'Rider 00',
        'Rider 01',
        'Rider 02',
      ]);
      expect(() => searchByRiderName('Rider', 0)).toThrow(RangeError);
    });

    it('returns [] for a blank query without touching the roster', async () => {
      await replaceRoster([riderEntry('a', 'Rider A', 'Club A')], NEW_META);

      expect(await searchByRiderName('')).toEqual([]);
      expect(await searchByRiderName('   ')).toEqual([]);
    });

    it('keeps two riders with the same name in different clubs as separate results', async () => {
      await replaceRoster(
        [
          riderEntry('a', 'Rowan Ashcombe', 'Club B', 'TM-00000011'),
          riderEntry('b', 'Rowan Ashcombe', 'Club A', 'TM-00000012'),
        ],
        NEW_META,
      );

      const matches = await searchByRiderName('Rowan Ashcombe');

      expect(matches.map((match) => [match.clubName, match.inventoryNumber])).toEqual([
        ['Club A', 'TM-00000012'],
        ['Club B', 'TM-00000011'],
      ]);
    });
  });
});
