// The SQLCipher database holding the offline roster and today's scan history (ADR 0001).
//
// Open / wipe rule (no lazy open, ever):
// - Operations (runDatabaseOperation and every repository function) only run on a connection that
//   openEncryptedDatabase() opened explicitly. The app calls it at startup with valid credentials
//   and after activation. Before that, or after closeDatabase(), operations reject with
//   DatabaseNotOpenError.
// - deleteDatabaseAndKey() (the wipe) puts the module into the wiped state: every operation rejects
//   with DatabaseWipedError until openEncryptedDatabase() is called again. The queue is FIFO, so
//   operations queued behind the wipe fail too, and an in-flight write can never recreate a
//   database (with a fresh key) after a wipe. Operations queued after a reopen run on the new
//   database; discarding stale session writes there is the caller's job (session generation).
//
// Concurrency: every database operation runs through one serial queue. expo-sqlite's
// withExclusiveTransactionAsync opens a second connection that never receives `PRAGMA key`, so it
// cannot read an encrypted file. Transactions therefore run on the single keyed connection via
// withTransactionAsync, and the queue keeps other queries from interleaving with them. The queue
// also makes close/delete wait for in-flight operations (the wipe closes before deleting).
//
// Never call runDatabaseOperation (or any repository function) from inside a running operation:
// the inner call waits behind the outer one forever (deadlock). Use the `database` argument the
// operation receives instead. Re-entrancy cannot be detected reliably without AsyncLocalStorage
// (unavailable in Hermes), so dev builds log `storage.queue_stalled` when a queued operation has
// waited longer than QUEUE_STALL_WARNING_MILLISECONDS.
import * as SQLite from 'expo-sqlite';

import { logger } from '../logging/logger';
import {
  CorruptDatabaseKeyError,
  createAndStoreDatabaseKey,
  deleteDatabaseKey,
  readDatabaseKey,
} from './secureCredentials';

export type CipherVersionCheck = (database: SQLite.SQLiteDatabase) => Promise<void>;

export interface OpenEncryptedDatabaseOptions {
  /** Defaults to requireSqlCipher. Injectable for tests. */
  cipherVersionCheck?: CipherVersionCheck;
}

export class DatabaseEncryptionUnavailableError extends Error {
  name = 'DatabaseEncryptionUnavailableError';
  constructor() {
    super(
      'PRAGMA cipher_version returned nothing: this build has no SQLCipher. Refusing to store data.',
    );
  }
}

/** An operation ran before openEncryptedDatabase() (or after closeDatabase()). A caller bug. */
export class DatabaseNotOpenError extends Error {
  name = 'DatabaseNotOpenError';
  constructor() {
    super('The database is not open. Call openEncryptedDatabase() first.');
  }
}

/** The database was wiped; operations fail until openEncryptedDatabase() is called again. */
export class DatabaseWipedError extends Error {
  name = 'DatabaseWipedError';
  constructor() {
    super('The database was wiped. Operations fail until openEncryptedDatabase() is called again.');
  }
}

export const DATABASE_FILE_NAME = 'trail-monitor-tags.db';

// Index i upgrades the schema from user_version i to i + 1. Never edit a shipped entry; append.
const SCHEMA_MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE roster_entries (
    qr_id_hash TEXT PRIMARY KEY NOT NULL,
    rider_name TEXT NOT NULL,
    club_name TEXT NOT NULL,
    tag_status TEXT NOT NULL,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    membership_valid_until TEXT,
    CHECK ((emergency_contact_name IS NULL) = (emergency_contact_phone IS NULL))
  );
  CREATE TABLE roster_meta (
    id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
    valid_until TEXT NOT NULL,
    synced_at TEXT NOT NULL,
    club_name TEXT
  );
  CREATE TABLE scan_history (
    id TEXT PRIMARY KEY NOT NULL,
    scanned_at TEXT NOT NULL,
    local_day TEXT NOT NULL,
    qr_id TEXT NOT NULL,
    status TEXT NOT NULL
      CHECK (status IN ('valid', 'expired', 'revoked', 'unable_to_verify', 'invalid_qr')),
    reason TEXT CHECK (reason IS NULL OR reason IN
      ('unknown_tag', 'roster_expired', 'no_roster', 'connection_failed', 'unrecognised_status')),
    source TEXT CHECK (source IS NULL OR source IN ('online', 'offline')),
    rider_name TEXT,
    club_name TEXT,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    membership_valid_until TEXT,
    roster_synced_at TEXT,
    CHECK ((emergency_contact_name IS NULL) = (emergency_contact_phone IS NULL)),
    CHECK (status NOT IN ('unable_to_verify', 'invalid_qr') OR (
      rider_name IS NULL AND club_name IS NULL AND emergency_contact_name IS NULL
      AND emergency_contact_phone IS NULL AND membership_valid_until IS NULL))
  );
  CREATE INDEX scan_history_by_day_and_time ON scan_history (local_day, scanned_at);
  CREATE INDEX scan_history_by_day_and_qr_id ON scan_history (local_day, qr_id, scanned_at);
  `,
  // Adds the 'club_inactive' reason. SQLite cannot alter a CHECK, so the table is rebuilt (same
  // columns in the same order, so SELECT * copies every row).
  `
  CREATE TABLE scan_history_with_club_inactive (
    id TEXT PRIMARY KEY NOT NULL,
    scanned_at TEXT NOT NULL,
    local_day TEXT NOT NULL,
    qr_id TEXT NOT NULL,
    status TEXT NOT NULL
      CHECK (status IN ('valid', 'expired', 'revoked', 'unable_to_verify', 'invalid_qr')),
    reason TEXT CHECK (reason IS NULL OR reason IN
      ('unknown_tag', 'roster_expired', 'no_roster', 'connection_failed', 'unrecognised_status',
       'club_inactive')),
    source TEXT CHECK (source IS NULL OR source IN ('online', 'offline')),
    rider_name TEXT,
    club_name TEXT,
    emergency_contact_name TEXT,
    emergency_contact_phone TEXT,
    membership_valid_until TEXT,
    roster_synced_at TEXT,
    CHECK ((emergency_contact_name IS NULL) = (emergency_contact_phone IS NULL)),
    CHECK (status NOT IN ('unable_to_verify', 'invalid_qr') OR (
      rider_name IS NULL AND club_name IS NULL AND emergency_contact_name IS NULL
      AND emergency_contact_phone IS NULL AND membership_valid_until IS NULL))
  );
  INSERT INTO scan_history_with_club_inactive SELECT * FROM scan_history;
  DROP TABLE scan_history;
  ALTER TABLE scan_history_with_club_inactive RENAME TO scan_history;
  CREATE INDEX scan_history_by_day_and_time ON scan_history (local_day, scanned_at);
  CREATE INDEX scan_history_by_day_and_qr_id ON scan_history (local_day, qr_id, scanned_at);
  `,
  // Adds the tag reason to roster rows. The roster is cleared so the next sync refills it with
  // reasons (no offline rows without them); scan_history is untouched. The club_name columns stay
  // (SQLCipher DROP COLUMN support is unverified): roster_meta.club_name now holds the cluster
  // name, while roster_entries.club_name keeps the rider's own club.
  `
  ALTER TABLE roster_entries ADD COLUMN reason TEXT;
  DELETE FROM roster_entries;
  DELETE FROM roster_meta;
  `,
  // Adds the printed inventory number (report-tag rider search and number match). Nullable: rows
  // synced before the backend sent it have none. The roster is cleared so the next sync refills it
  // with numbers; scan_history is untouched. To reverse: DROP INDEX, then clear the roster again.
  `
  ALTER TABLE roster_entries ADD COLUMN inventory_number TEXT;
  CREATE INDEX roster_entries_by_inventory_number ON roster_entries (inventory_number);
  DELETE FROM roster_entries;
  DELETE FROM roster_meta;
  `,
];

const MISSING_DATABASE_FILE_MESSAGE_PATTERN = /not found/i;
export const QUEUE_STALL_WARNING_MILLISECONDS = 5000;

let openDatabaseConnection: SQLite.SQLiteDatabase | null = null;
let isWipedUntilExplicitOpen = false;
let serialQueueTail: Promise<unknown> = Promise.resolve();

// Dev-only deadlock hint: a task that waits this long is almost always behind a nested call.
function startQueueStallWatchdog(): () => void {
  if (!__DEV__) return () => undefined;
  const stallTimer = setTimeout(() => {
    logger.warn('storage.queue_stalled', { waitedMilliseconds: QUEUE_STALL_WARNING_MILLISECONDS });
  }, QUEUE_STALL_WARNING_MILLISECONDS);
  return () => clearTimeout(stallTimer);
}

function runSerially<Result>(task: () => Promise<Result>): Promise<Result> {
  const stopQueueStallWatchdog = startQueueStallWatchdog();
  const taskResult = serialQueueTail.then(() => {
    stopQueueStallWatchdog();
    return task();
  });
  // The caller receives the failure through taskResult; the queue itself must keep going.
  serialQueueTail = taskResult.catch(() => undefined);
  return taskResult;
}

/** Default cipher check: fail fast when the native build lacks SQLCipher. */
export async function requireSqlCipher(database: SQLite.SQLiteDatabase): Promise<void> {
  const cipherVersionRow = await database.getFirstAsync<{ cipher_version: string | null }>(
    'PRAGMA cipher_version',
  );
  if (!cipherVersionRow?.cipher_version) throw new DatabaseEncryptionUnavailableError();
}

async function deleteDatabaseFileIfPresent(): Promise<void> {
  try {
    await SQLite.deleteDatabaseAsync(DATABASE_FILE_NAME);
  } catch (deleteError) {
    const isAlreadyMissing =
      deleteError instanceof Error &&
      MISSING_DATABASE_FILE_MESSAGE_PATTERN.test(deleteError.message);
    if (!isAlreadyMissing) throw deleteError;
  }
}

// A file left without a usable key (interrupted wipe, corrupt key) can never be decrypted, so it is
// deleted before a new key is stored (overwriting any corrupt one). Deleting first keeps this safe
// to repeat if the app dies halfway.
async function getOrCreateHexKey(): Promise<string> {
  let isStoredKeyCorrupt = false;
  try {
    const existingHexKey = await readDatabaseKey();
    if (existingHexKey !== null) return existingHexKey;
  } catch (readError) {
    if (!(readError instanceof CorruptDatabaseKeyError)) throw readError;
    isStoredKeyCorrupt = true;
  }
  await deleteDatabaseFileIfPresent();
  const newHexKey = await createAndStoreDatabaseKey();
  if (isStoredKeyCorrupt) logger.warn('storage.corrupt_key_replaced');
  return newHexKey;
}

async function migrateSchema(database: SQLite.SQLiteDatabase): Promise<void> {
  const versionRow = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentSchemaVersion = versionRow?.user_version ?? 0;
  if (currentSchemaVersion > SCHEMA_MIGRATIONS.length) {
    throw new Error(
      `Database schema version ${currentSchemaVersion} is newer than this app supports (${SCHEMA_MIGRATIONS.length}).`,
    );
  }
  for (
    let fromVersion = currentSchemaVersion;
    fromVersion < SCHEMA_MIGRATIONS.length;
    fromVersion++
  ) {
    await database.withTransactionAsync(async () => {
      await database.execAsync(SCHEMA_MIGRATIONS[fromVersion]);
      await database.execAsync(`PRAGMA user_version = ${fromVersion + 1}`);
    });
  }
}

async function openKeyedAndMigratedDatabase(
  cipherVersionCheck: CipherVersionCheck,
): Promise<SQLite.SQLiteDatabase> {
  const hexKey = await getOrCreateHexKey();
  const database = await SQLite.openDatabaseAsync(DATABASE_FILE_NAME);
  try {
    // SQLCipher only accepts the key as the first statement; the raw-key form skips key derivation.
    await database.execAsync(`PRAGMA key = "x'${hexKey}'"`);
    await cipherVersionCheck(database);
    await migrateSchema(database);
  } catch (openError) {
    await database.closeAsync();
    throw openError;
  }
  logger.info('storage.database_opened', { schemaVersion: SCHEMA_MIGRATIONS.length });
  return database;
}

/**
 * Opens (once) the encrypted database: key first, then the cipher check, then migrations. Must be
 * called before any operation, and again after a wipe (see the module header). A missing or
 * corrupt key is replaced by a new one, deleting any database file it can no longer decrypt.
 */
export function openEncryptedDatabase(
  options: OpenEncryptedDatabaseOptions = {},
): Promise<SQLite.SQLiteDatabase> {
  return runSerially(async () => {
    openDatabaseConnection ??= await openKeyedAndMigratedDatabase(
      options.cipherVersionCheck ?? requireSqlCipher,
    );
    isWipedUntilExplicitOpen = false;
    return openDatabaseConnection;
  });
}

/**
 * Runs one storage operation on the open database, serialized with every other operation. Rejects
 * with DatabaseWipedError when a wipe ran before it (in queue order) without a reopen in between,
 * and with DatabaseNotOpenError when openEncryptedDatabase() has not run. Never call it, or any repository
 * function, inside `operation`: that deadlocks. Use the `database` argument.
 */
export function runDatabaseOperation<Result>(
  operation: (database: SQLite.SQLiteDatabase) => Promise<Result>,
): Promise<Result> {
  return runSerially(async () => {
    if (isWipedUntilExplicitOpen) throw new DatabaseWipedError();
    if (openDatabaseConnection === null) throw new DatabaseNotOpenError();
    return operation(openDatabaseConnection);
  });
}

async function closeOpenConnection(): Promise<void> {
  const connectionToClose = openDatabaseConnection;
  openDatabaseConnection = null;
  await connectionToClose?.closeAsync();
}

export function closeDatabase(): Promise<void> {
  return runSerially(closeOpenConnection);
}

/**
 * Test-only (jest.setup.ts runs it after every test): closes any open connection and clears the
 * wiped flag and the queue, so each test starts from the "never opened" state. Throws outside Jest.
 */
export async function resetDatabaseModuleStateForTests(): Promise<void> {
  if (process.env.JEST_WORKER_ID === undefined) {
    throw new Error('resetDatabaseModuleStateForTests() may only run under Jest.');
  }
  isWipedUntilExplicitOpen = false;
  serialQueueTail = Promise.resolve();
  await closeOpenConnection();
}

/**
 * Wipe step: closes the connection, deletes the database file (already missing is fine), then the
 * key. From the moment it starts, operations reject with DatabaseWipedError until
 * openEncryptedDatabase() is called again (which creates a fresh, empty database with a new key).
 */
export function deleteDatabaseAndKey(): Promise<void> {
  return runSerially(async () => {
    isWipedUntilExplicitOpen = true;
    await closeOpenConnection();
    await deleteDatabaseFileIfPresent();
    await deleteDatabaseKey();
    logger.info('storage.database_and_key_deleted');
  });
}
