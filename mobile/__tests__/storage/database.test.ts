import { sqliteAdapter } from '../../test-support/sqliteBetterSqlite3Adapter';
import { logger } from '../../src/logging/logger';
import {
  closeDatabase,
  DATABASE_FILE_NAME,
  DatabaseEncryptionUnavailableError,
  DatabaseNotOpenError,
  DatabaseWipedError,
  deleteDatabaseAndKey,
  openEncryptedDatabase,
  QUEUE_STALL_WARNING_MILLISECONDS,
  resetDatabaseModuleStateForTests,
  runDatabaseOperation,
} from '../../src/storage/database';
import { findByHash, getRosterMeta, replaceRoster } from '../../src/storage/rosterRepository';
import { hasDatabaseKey, readDatabaseKey } from '../../src/storage/secureCredentials';
import { secureStoreMock } from '../../test-support/secureStoreMock';

const SAMPLE_ROSTER_ENTRY = {
  qrIdHash: 'a'.repeat(64),
  riderName: 'Rider A',
  clubName: 'Club A',
  tagStatus: 'valid',
};
const SAMPLE_ROSTER_META = {
  validUntil: '2026-12-20T00:00:00.000Z',
  syncedAt: '2026-12-15T08:00:00.000Z',
};

describe('database', () => {
  afterEach(async () => {
    await closeDatabase();
  });

  it('creates the schema and records the schema version', async () => {
    const database = await openEncryptedDatabase();

    const tables = await database.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    expect(tables.map((table) => table.name)).toEqual([
      'roster_entries',
      'roster_meta',
      'scan_history',
    ]);
    const historyColumns = await database.getAllAsync<{ name: string }>(
      'PRAGMA table_info(scan_history)',
    );
    expect(historyColumns.map((column) => column.name)).toEqual([
      'id',
      'scanned_at',
      'local_day',
      'qr_id',
      'status',
      'reason',
      'source',
      'rider_name',
      'club_name',
      'emergency_contact_name',
      'emergency_contact_phone',
      'membership_valid_until',
      'roster_synced_at',
    ]);
    expect(await database.getFirstAsync('PRAGMA user_version')).toEqual({ user_version: 4 });
  });

  it('keeps the scan_history indexes and accepts the club_inactive reason after the rebuild migration', async () => {
    const database = await openEncryptedDatabase();

    const indexes = await database.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'scan_history' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    expect(indexes.map((index) => index.name)).toEqual([
      'scan_history_by_day_and_qr_id',
      'scan_history_by_day_and_time',
    ]);
    const insertWithReason = (id: string, reason: string) =>
      database.runAsync(
        "INSERT INTO scan_history (id, scanned_at, local_day, qr_id, status, reason, source) VALUES (?, '2026-12-17T10:00:00.000Z', '2026-12-17', 'q', 'unable_to_verify', ?, 'online')",
        [id, reason],
      );
    await expect(insertWithReason('a', 'club_inactive')).resolves.toBeDefined();
    await expect(insertWithReason('b', 'not_a_reason')).rejects.toThrow();
  });

  it('migrates a v2 database to v3: history survives, roster tables are emptied, reason column added', async () => {
    const version2Database = await openEncryptedDatabase();
    await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
    await version2Database.runAsync(
      "INSERT INTO scan_history (id, scanned_at, local_day, qr_id, status, source) VALUES ('h1', '2026-12-17T10:00:00.000Z', '2026-12-17', 'q', 'valid', 'online')",
    );
    // Rewind to the v2 shape (no reason column) so migration 3 runs on a populated database.
    await version2Database.execAsync('DROP INDEX roster_entries_by_inventory_number');
    await version2Database.execAsync('ALTER TABLE roster_entries DROP COLUMN inventory_number');
    await version2Database.execAsync('ALTER TABLE roster_entries DROP COLUMN reason');
    await version2Database.execAsync('PRAGMA user_version = 2');
    await closeDatabase();

    const migratedDatabase = await openEncryptedDatabase();

    expect(await migratedDatabase.getFirstAsync('PRAGMA user_version')).toEqual({
      user_version: 4,
    });
    expect(await migratedDatabase.getAllAsync('SELECT id FROM scan_history')).toEqual([
      { id: 'h1' },
    ]);
    expect(await migratedDatabase.getAllAsync('SELECT * FROM roster_entries')).toEqual([]);
    expect(await migratedDatabase.getAllAsync('SELECT * FROM roster_meta')).toEqual([]);
    const rosterColumns = await migratedDatabase.getAllAsync<{ name: string }>(
      'PRAGMA table_info(roster_entries)',
    );
    expect(rosterColumns.map((column) => column.name)).toContain('reason');
  });

  it('migrates a v3 database to v4: inventory_number column and index added, roster emptied, history kept', async () => {
    const version3Database = await openEncryptedDatabase();
    await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
    await version3Database.runAsync(
      "INSERT INTO scan_history (id, scanned_at, local_day, qr_id, status, source) VALUES ('h1', '2026-12-17T10:00:00.000Z', '2026-12-17', 'q', 'valid', 'online')",
    );
    // Rewind to the v3 shape (no inventory_number column or index) so migration 4 runs on data.
    await version3Database.execAsync('DROP INDEX roster_entries_by_inventory_number');
    await version3Database.execAsync('ALTER TABLE roster_entries DROP COLUMN inventory_number');
    await version3Database.execAsync('PRAGMA user_version = 3');
    await closeDatabase();

    const migratedDatabase = await openEncryptedDatabase();

    expect(await migratedDatabase.getFirstAsync('PRAGMA user_version')).toEqual({
      user_version: 4,
    });
    expect(await migratedDatabase.getAllAsync('SELECT id FROM scan_history')).toEqual([
      { id: 'h1' },
    ]);
    expect(await migratedDatabase.getAllAsync('SELECT * FROM roster_entries')).toEqual([]);
    expect(await migratedDatabase.getAllAsync('SELECT * FROM roster_meta')).toEqual([]);
    const rosterColumns = await migratedDatabase.getAllAsync<{ name: string }>(
      'PRAGMA table_info(roster_entries)',
    );
    expect(rosterColumns.map((column) => column.name)).toContain('inventory_number');
    const rosterIndexes = await migratedDatabase.getAllAsync<{ name: string }>(
      'PRAGMA index_list(roster_entries)',
    );
    expect(rosterIndexes.map((index) => index.name)).toContain(
      'roster_entries_by_inventory_number',
    );
  });

  it('returns the same connection on repeated opens', async () => {
    const firstOpen = await openEncryptedDatabase();
    const secondOpen = await openEncryptedDatabase();

    expect(secondOpen).toBe(firstOpen);
    expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(1);
  });

  it('keys the connection first with the stored hex key in raw x-form', async () => {
    await openEncryptedDatabase();

    const hexKey = await readDatabaseKey();
    expect(hexKey).toMatch(/^[0-9a-f]{64}$/);
    expect(sqliteAdapter.getAppliedEncryptionKeyExpressions(DATABASE_FILE_NAME)).toEqual([
      `"x'${hexKey}'"`,
    ]);
  });

  it('rejects operations before the first explicit open and after a close', async () => {
    await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).rejects.toBeInstanceOf(
      DatabaseNotOpenError,
    );
    expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
    expect(await hasDatabaseKey()).toBe(false);

    await openEncryptedDatabase();
    await closeDatabase();

    await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseNotOpenError);
  });

  it('reopens an existing database with the same key and keeps its data', async () => {
    await openEncryptedDatabase();
    await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
    await closeDatabase();

    await openEncryptedDatabase();
    expect(await findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).toMatchObject(SAMPLE_ROSTER_ENTRY);
    const appliedKeys = sqliteAdapter.getAppliedEncryptionKeyExpressions(DATABASE_FILE_NAME);
    expect(appliedKeys).toHaveLength(2);
    expect(appliedKeys[1]).toBe(appliedKeys[0]);
  });

  describe('cipher check', () => {
    it('throws and closes the connection when cipher_version returns no row', async () => {
      sqliteAdapter.setSimulatedCipherVersion(null);

      await expect(openEncryptedDatabase()).rejects.toBeInstanceOf(
        DatabaseEncryptionUnavailableError,
      );
      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(0);
    });

    it('throws when cipher_version is an empty string', async () => {
      sqliteAdapter.setSimulatedCipherVersion('');

      await expect(openEncryptedDatabase()).rejects.toBeInstanceOf(
        DatabaseEncryptionUnavailableError,
      );
    });

    it('opens when cipher_version reports a version', async () => {
      await expect(openEncryptedDatabase()).resolves.toBeDefined();
    });

    it('runs an injected check after the key and before migrations', async () => {
      const injectedCheckCalls: number[] = [];
      const injectedCheck = jest.fn(async () => {
        injectedCheckCalls.push(
          sqliteAdapter.getAppliedEncryptionKeyExpressions(DATABASE_FILE_NAME).length,
        );
      });

      const database = await openEncryptedDatabase({ cipherVersionCheck: injectedCheck });

      expect(injectedCheck).toHaveBeenCalledWith(database);
      expect(injectedCheckCalls).toEqual([1]);
    });

    it('fails the open when the injected check fails, and a later open can retry', async () => {
      const failingCheck = async () => {
        throw new DatabaseEncryptionUnavailableError();
      };

      await expect(openEncryptedDatabase({ cipherVersionCheck: failingCheck })).rejects.toThrow(
        DatabaseEncryptionUnavailableError,
      );
      await expect(openEncryptedDatabase()).resolves.toBeDefined();
    });
  });

  it('replaces a corrupt stored key and the database it can no longer open', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    await openEncryptedDatabase();
    await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
    await closeDatabase();
    const storedItem = secureStoreMock.getStoredItem('tmt.database_key');
    if (storedItem === undefined) throw new Error('expected a stored key');
    storedItem.value = 'not-a-hex-key';

    await expect(openEncryptedDatabase()).resolves.toBeDefined();

    expect(await readDatabaseKey()).toMatch(/^[0-9a-f]{64}$/);
    expect(await findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).toBeNull();
    expect(await getRosterMeta()).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith('storage.corrupt_key_replaced');
    warnSpy.mockRestore();
  });

  it('replaces a database file left without its key (interrupted wipe)', async () => {
    await openEncryptedDatabase();
    await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
    await closeDatabase();
    secureStoreMock.reset();

    await openEncryptedDatabase();
    expect(await findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).toBeNull();
    expect(await hasDatabaseKey()).toBe(true);
  });

  describe('deleteDatabaseAndKey', () => {
    it('closes the open connection, then deletes the file and the key', async () => {
      await openEncryptedDatabase();
      await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(1);

      // The adapter rejects deleting an open database, so success proves the close came first.
      await deleteDatabaseAndKey();

      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(0);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(await hasDatabaseKey()).toBe(false);
    });

    it('tolerates an already-missing file and key', async () => {
      await expect(deleteDatabaseAndKey()).resolves.toBeUndefined();
      await expect(deleteDatabaseAndKey()).resolves.toBeUndefined();
    });

    it('waits for an in-flight operation before closing', async () => {
      await openEncryptedDatabase();
      let releaseOperation: () => void = () => undefined;
      const operationStarted = new Promise<void>((resolveStarted) => {
        void runDatabaseOperation(async (database) => {
          resolveStarted();
          await new Promise<void>((resolveRelease) => {
            releaseOperation = resolveRelease;
          });
          await database.getFirstAsync('SELECT COUNT(*) AS row_count FROM roster_entries');
        });
      });
      await operationStarted;

      const deletion = deleteDatabaseAndKey();
      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(1);
      releaseOperation();
      await deletion;

      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
    });

    it('rejects every operation after the wipe until an explicit reopen', async () => {
      await openEncryptedDatabase();
      await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
      const oldHexKey = await readDatabaseKey();

      await deleteDatabaseAndKey();

      await expect(findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).rejects.toBeInstanceOf(
        DatabaseWipedError,
      );
      await closeDatabase();
      await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseWipedError);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(await hasDatabaseKey()).toBe(false);

      await openEncryptedDatabase();

      expect(await findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash)).toBeNull();
      expect(await readDatabaseKey()).not.toBe(oldHexKey);
    });

    it('fails a write queued behind the wipe instead of recreating the database', async () => {
      await openEncryptedDatabase();

      const writeBeforeWipe = replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);
      const wipe = deleteDatabaseAndKey();
      const writeAfterWipe = replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);

      await expect(writeBeforeWipe).resolves.toBeUndefined();
      await expect(wipe).resolves.toBeUndefined();
      await expect(writeAfterWipe).rejects.toBeInstanceOf(DatabaseWipedError);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(0);
      expect(await hasDatabaseKey()).toBe(false);
    });

    it('runs operations queued after a reopen on the fresh database', async () => {
      await openEncryptedDatabase();
      await replaceRoster([SAMPLE_ROSTER_ENTRY], SAMPLE_ROSTER_META);

      const wipe = deleteDatabaseAndKey();
      const staleRead = findByHash(SAMPLE_ROSTER_ENTRY.qrIdHash);
      const reopen = openEncryptedDatabase();
      const freshRead = getRosterMeta();

      await wipe;
      await expect(staleRead).rejects.toBeInstanceOf(DatabaseWipedError);
      await reopen;
      await expect(freshRead).resolves.toBeNull();
    });
  });

  describe('resetDatabaseModuleStateForTests', () => {
    it('returns the module to the never-opened state after a wipe', async () => {
      await openEncryptedDatabase();
      await deleteDatabaseAndKey();
      await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseWipedError);

      await resetDatabaseModuleStateForTests();

      await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseNotOpenError);
    });

    it('closes the open connection', async () => {
      await openEncryptedDatabase();

      await resetDatabaseModuleStateForTests();

      expect(sqliteAdapter.countOpenConnections(DATABASE_FILE_NAME)).toBe(0);
      await expect(getRosterMeta()).rejects.toBeInstanceOf(DatabaseNotOpenError);
    });

    it('refuses to run outside Jest', async () => {
      const jestWorkerId = process.env.JEST_WORKER_ID;
      delete process.env.JEST_WORKER_ID;
      try {
        await expect(resetDatabaseModuleStateForTests()).rejects.toThrow(/only run under Jest/);
      } finally {
        process.env.JEST_WORKER_ID = jestWorkerId;
      }
    });
  });

  describe('queue stall watchdog', () => {
    afterEach(() => {
      jest.useRealTimers();
    });

    it('warns when an operation waits longer than the threshold behind another one', async () => {
      await openEncryptedDatabase();
      jest.useFakeTimers();
      const warnSpy = jest.spyOn(logger, 'warn');
      let releaseBlockingOperation: () => void = () => undefined;
      const blockingOperation = runDatabaseOperation(
        () =>
          new Promise<void>((resolveRelease) => {
            releaseBlockingOperation = resolveRelease;
          }),
      );
      const waitingOperation = getRosterMeta();

      await jest.advanceTimersByTimeAsync(QUEUE_STALL_WARNING_MILLISECONDS - 1);
      expect(warnSpy).not.toHaveBeenCalledWith('storage.queue_stalled', expect.anything());
      await jest.advanceTimersByTimeAsync(1);
      expect(warnSpy).toHaveBeenCalledWith('storage.queue_stalled', {
        waitedMilliseconds: QUEUE_STALL_WARNING_MILLISECONDS,
      });

      releaseBlockingOperation();
      await blockingOperation;
      await expect(waitingOperation).resolves.toBeNull();
      warnSpy.mockRestore();
    });

    it('does not warn when operations start promptly', async () => {
      await openEncryptedDatabase();
      jest.useFakeTimers();
      const warnSpy = jest.spyOn(logger, 'warn');

      await getRosterMeta();
      await getRosterMeta();
      await jest.advanceTimersByTimeAsync(QUEUE_STALL_WARNING_MILLISECONDS * 2);

      expect(warnSpy).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });
});
