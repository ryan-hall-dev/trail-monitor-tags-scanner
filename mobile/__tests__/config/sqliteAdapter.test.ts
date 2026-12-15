import * as SQLite from 'expo-sqlite';

import { sqliteAdapter } from '../../test-support/sqliteBetterSqlite3Adapter';

const DATABASE_NAME = 'adapter-test.db';
const SAMPLE_KEY_EXPRESSION = `"x'${'ab'.repeat(32)}'"`;
const OTHER_KEY_EXPRESSION = `"x'${'cd'.repeat(32)}'"`;

async function openWithRidersTable(databaseName = DATABASE_NAME) {
  const database = await SQLite.openDatabaseAsync(databaseName);
  await database.execAsync(
    'CREATE TABLE riders (id INTEGER PRIMARY KEY, name TEXT NOT NULL, active INTEGER, photo BLOB);',
  );
  return database;
}

describe('sqliteBetterSqlite3Adapter', () => {
  it('runs statements with positional, variadic and named parameters', async () => {
    const database = await openWithRidersTable();

    const firstInsert = await database.runAsync(
      'INSERT INTO riders (name, active) VALUES (?, ?)',
      'Rider A',
      true,
    );
    const secondInsert = await database.runAsync(
      'INSERT INTO riders (name, active) VALUES (?, ?)',
      ['Rider B', false],
    );
    await database.runAsync('INSERT INTO riders (name, photo) VALUES ($name, $photo)', {
      $name: 'Rider C',
      $photo: new Uint8Array([1, 2, 3]),
    });

    expect(firstInsert).toEqual({ lastInsertRowId: 1, changes: 1 });
    expect(secondInsert.lastInsertRowId).toBe(2);
    expect(await database.getAllAsync('SELECT name, active FROM riders ORDER BY id')).toEqual([
      { name: 'Rider A', active: 1 },
      { name: 'Rider B', active: 0 },
      { name: 'Rider C', active: null },
    ]);
    const riderWithPhoto = await database.getFirstAsync<{ photo: Uint8Array }>(
      'SELECT photo FROM riders WHERE name = ?',
      'Rider C',
    );
    expect(riderWithPhoto?.photo).toEqual(new Uint8Array([1, 2, 3]));
    expect(await database.getFirstAsync('SELECT * FROM riders WHERE id = ?', 99)).toBeNull();
  });

  it('commits a successful transaction and rolls back a failed one', async () => {
    const database = await openWithRidersTable();

    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync('INSERT INTO riders (name) VALUES (?)', 'Committed');
    });
    await expect(
      database.withTransactionAsync(async () => {
        await database.runAsync('INSERT INTO riders (name) VALUES (?)', 'Rolled back');
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');

    expect(await database.getAllAsync('SELECT name FROM riders')).toEqual([{ name: 'Committed' }]);
    expect(await database.isInTransactionAsync()).toBe(false);
  });

  it('executes a prepared statement with positional, variadic and named parameters', async () => {
    const database = await openWithRidersTable();
    const insertStatement = await database.prepareAsync(
      'INSERT INTO riders (name, active) VALUES ($name, $active)',
    );
    const positionalInsertStatement = await database.prepareAsync(
      'INSERT INTO riders (name, active) VALUES (?, ?)',
    );

    const firstInsert = await insertStatement.executeAsync({ $name: 'Rider A', $active: true });
    const secondInsert = await positionalInsertStatement.executeAsync('Rider B', false);
    await positionalInsertStatement.executeAsync(['Rider C', null]);

    expect(firstInsert.lastInsertRowId).toBe(1);
    expect(firstInsert.changes).toBe(1);
    expect(secondInsert.lastInsertRowId).toBe(2);
    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_NAME)).toBe(2);
    await insertStatement.finalizeAsync();
    await positionalInsertStatement.finalizeAsync();
    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_NAME)).toBe(0);

    const selectStatement = await database.prepareAsync(
      'SELECT name, active FROM riders WHERE id > ? ORDER BY id',
    );
    const selectResult = await selectStatement.executeAsync<{ name: string; active: number }>(1);
    expect(await selectResult.getAllAsync()).toEqual([
      { name: 'Rider B', active: 0 },
      { name: 'Rider C', active: null },
    ]);
    expect(await selectResult.getFirstAsync()).toEqual({ name: 'Rider B', active: 0 });
    expect(await (await selectStatement.executeAsync(99)).getFirstAsync()).toBeNull();
    await selectStatement.finalizeAsync();
  });

  it('rejects any use of a finalized statement, and finalizes statements on close', async () => {
    const database = await openWithRidersTable();
    const insertStatement = await database.prepareAsync('INSERT INTO riders (name) VALUES (?)');
    const selectStatement = await database.prepareAsync('SELECT name FROM riders');
    const selectResult = await selectStatement.executeAsync();

    await insertStatement.finalizeAsync();
    await expect(insertStatement.executeAsync('Rider A')).rejects.toThrow(
      'Access to closed resource',
    );
    await expect(insertStatement.finalizeAsync()).rejects.toThrow('Access to closed resource');

    await database.closeAsync();
    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_NAME)).toBe(0);
    await expect(selectStatement.executeAsync()).rejects.toThrow('Access to closed resource');
    await expect(selectResult.getAllAsync()).rejects.toThrow('Access to closed resource');
  });

  it('runs prepared statements inside the surrounding transaction', async () => {
    const database = await openWithRidersTable();
    const insertStatement = await database.prepareAsync('INSERT INTO riders (name) VALUES (?)');

    await database.withTransactionAsync(async () => {
      await insertStatement.executeAsync('Committed');
    });
    await expect(
      database.withTransactionAsync(async () => {
        await insertStatement.executeAsync('Rolled back');
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    await insertStatement.finalizeAsync();

    expect(await database.getAllAsync('SELECT name FROM riders')).toEqual([{ name: 'Committed' }]);
  });

  it('requires the key before preparing a statement on an encrypted file', async () => {
    const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await database.execAsync(`PRAGMA key = ${SAMPLE_KEY_EXPRESSION}`);
    await database.execAsync('CREATE TABLE meta (k TEXT);');
    await database.closeAsync();

    const unkeyedDatabase = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await expect(unkeyedDatabase.prepareAsync('SELECT * FROM meta')).rejects.toThrow(
      'file is not a database',
    );
  });

  it('keeps data across close and reopen, and deletes only closed databases', async () => {
    const database = await openWithRidersTable();
    await database.runAsync('INSERT INTO riders (name) VALUES (?)', 'Persisted');

    await expect(SQLite.deleteDatabaseAsync(DATABASE_NAME)).rejects.toThrow(/currently open/);
    await database.closeAsync();
    const reopenedDatabase = await SQLite.openDatabaseAsync(DATABASE_NAME);
    expect(await reopenedDatabase.getFirstAsync('SELECT name FROM riders')).toEqual({
      name: 'Persisted',
    });
    await reopenedDatabase.closeAsync();

    await SQLite.deleteDatabaseAsync(DATABASE_NAME);
    expect(sqliteAdapter.databaseFileExists(DATABASE_NAME)).toBe(false);
    await expect(SQLite.deleteDatabaseAsync(DATABASE_NAME)).rejects.toThrow(/not found/);
  });

  it('records PRAGMA key and requires the same key on reopen', async () => {
    const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await database.execAsync(`PRAGMA key = ${SAMPLE_KEY_EXPRESSION};`);
    await database.execAsync('CREATE TABLE meta (k TEXT);');
    await database.closeAsync();

    expect(sqliteAdapter.getAppliedEncryptionKeyExpressions(DATABASE_NAME)).toEqual([
      SAMPLE_KEY_EXPRESSION,
    ]);

    const wrongKeyDatabase = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await wrongKeyDatabase.execAsync(`PRAGMA key = ${OTHER_KEY_EXPRESSION}`);
    await expect(wrongKeyDatabase.getAllAsync('SELECT * FROM meta')).rejects.toThrow(
      'file is not a database',
    );
    await wrongKeyDatabase.closeAsync();

    const unkeyedDatabase = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await expect(unkeyedDatabase.getAllAsync('SELECT * FROM meta')).rejects.toThrow(
      'file is not a database',
    );
    await unkeyedDatabase.closeAsync();

    const rightKeyDatabase = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await rightKeyDatabase.execAsync(`PRAGMA key = ${SAMPLE_KEY_EXPRESSION}`);
    expect(await rightKeyDatabase.getAllAsync('SELECT * FROM meta')).toEqual([]);
  });

  it('refuses PRAGMA key after other statements or mixed into a batch', async () => {
    const database = await openWithRidersTable();
    await expect(database.execAsync(`PRAGMA key = ${SAMPLE_KEY_EXPRESSION}`)).rejects.toThrow(
      /before any other statement/,
    );

    const otherDatabase = await SQLite.openDatabaseAsync('other.db');
    await expect(
      otherDatabase.execAsync(`PRAGMA key = ${SAMPLE_KEY_EXPRESSION}; CREATE TABLE t (a);`),
    ).rejects.toThrow(/on its own/);
  });

  it('reports the simulated cipher version, or none when SQLCipher is unavailable', async () => {
    const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
    expect(await database.getFirstAsync('PRAGMA cipher_version')).toEqual({
      cipher_version: sqliteAdapter.DEFAULT_SIMULATED_CIPHER_VERSION,
    });

    sqliteAdapter.setSimulatedCipherVersion(null);
    expect(await database.getFirstAsync('PRAGMA cipher_version;')).toBeNull();
  });

  it('starts every test from an empty directory with no open connections', async () => {
    expect(sqliteAdapter.databaseFileExists(DATABASE_NAME)).toBe(false);
    expect(sqliteAdapter.countOpenConnections(DATABASE_NAME)).toBe(0);
    expect(sqliteAdapter.countUnfinalizedStatements(DATABASE_NAME)).toBe(0);
  });
});
