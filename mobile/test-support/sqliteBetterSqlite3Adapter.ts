// Runs storage code against real SQLite in Jest: implements the subset of expo-sqlite's async API
// that the storage layer uses, backed by better-sqlite3 files in a temp directory. Wired up in
// jest.setup.ts, so `import * as SQLite from 'expo-sqlite'` resolves here in every test.
//
// better-sqlite3 has no SQLCipher, so encryption is simulated:
// - `PRAGMA key = ...` is recorded instead of executed. It must be the first statement on a
//   connection, sent on its own. Reopening a keyed file with a different key (or none), or keying a
//   file that was created without a key, fails with "file is not a database", as in SQLCipher.
// - `PRAGMA cipher_version` returns the simulated version (default below). Set it to null with
//   `sqliteAdapter.setSimulatedCipherVersion(null)` to simulate a build without SQLCipher.
import BetterSqlite3 from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

type SqliteBindValue = string | number | boolean | null | Uint8Array;
type SqliteBindParams = SqliteBindValue[] | Record<string, SqliteBindValue>;
type SqliteVariadicBindParams = (SqliteBindValue | SqliteBindParams)[];
type SqliteRow = Record<string, unknown>;

export interface SqliteRunResult {
  lastInsertRowId: number;
  changes: number;
}

/** Subset of expo-sqlite's SQLiteExecuteAsyncResult (no async iteration or resetAsync). */
export interface SqliteExecuteResult<Row> extends SqliteRunResult {
  getFirstAsync(): Promise<Row | null>;
  getAllAsync(): Promise<Row[]>;
}

const IN_MEMORY_DATABASE_NAME = ':memory:';
const DEFAULT_SIMULATED_CIPHER_VERSION = '4.6.1 community';
const SIDECAR_FILE_SUFFIXES = ['', '-journal', '-wal', '-shm'];

const ENCRYPTION_KEY_PRAGMA_PATTERN = /^\s*PRAGMA\s+key\s*=\s*([^;]+?)\s*;?\s*$/i;
const ANY_ENCRYPTION_KEY_PRAGMA_PATTERN = /PRAGMA\s+key\b/i;
const CIPHER_VERSION_PRAGMA_PATTERN = /^\s*PRAGMA\s+cipher_version\s*;?\s*$/i;
const NAMED_PARAMETER_PREFIX_PATTERN = /^[$:@]/;
// The message expo-sqlite's native AccessClosedResourceException uses.
const ACCESS_CLOSED_RESOURCE_MESSAGE = 'Access to closed resource';

let temporaryDatabaseDirectory: string | undefined;
let simulatedCipherVersion: string | null = DEFAULT_SIMULATED_CIPHER_VERSION;
const openConnectionsByDatabaseName = new Map<string, Set<BetterSqlite3AdapterDatabase>>();
const encryptionKeyExpressionByDatabaseName = new Map<string, string>();
const appliedEncryptionKeyExpressionsByDatabaseName = new Map<string, string[]>();

function getTemporaryDatabaseDirectory(): string {
  temporaryDatabaseDirectory ??= mkdtempSync(join(tmpdir(), 'tmt-sqlite-'));
  return temporaryDatabaseDirectory;
}

function getDatabaseFilePath(databaseName: string): string {
  return join(getTemporaryDatabaseDirectory(), databaseName);
}

function toBetterSqlite3BindValue(value: SqliteBindValue): unknown {
  if (value === undefined) {
    throw new Error('sqliteAdapter: undefined cannot be bound to a SQL parameter; use null.');
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Uint8Array && !Buffer.isBuffer(value)) return Buffer.from(value);
  return value;
}

function isBindParamsCollection(value: unknown): value is SqliteBindParams {
  return (
    Array.isArray(value) ||
    (typeof value === 'object' && value !== null && !(value instanceof Uint8Array))
  );
}

// Mirrors expo-sqlite: one array/object argument is the parameter list; otherwise the arguments are.
function normalizeBindParams(variadicParams: SqliteVariadicBindParams): unknown[] {
  const onlyParam = variadicParams.length === 1 ? variadicParams[0] : undefined;
  const bindParams = isBindParamsCollection(onlyParam)
    ? onlyParam
    : (variadicParams as SqliteBindValue[]);
  if (Array.isArray(bindParams)) {
    return [bindParams.map(toBetterSqlite3BindValue)];
  }
  const namedParams: Record<string, unknown> = {};
  for (const [parameterName, value] of Object.entries(bindParams)) {
    namedParams[parameterName.replace(NAMED_PARAMETER_PREFIX_PATTERN, '')] =
      toBetterSqlite3BindValue(value);
  }
  return [namedParams];
}

// expo-sqlite returns blobs as Uint8Array; better-sqlite3 returns Buffer.
function toExpoSqliteRow(betterSqlite3Row: unknown): SqliteRow {
  const row: SqliteRow = {};
  for (const [columnName, value] of Object.entries(betterSqlite3Row as SqliteRow)) {
    row[columnName] = Buffer.isBuffer(value) ? new Uint8Array(value) : value;
  }
  return row;
}

// Mirrors expo-sqlite's SQLiteStatement: runs on its database's connection (so it takes part in any
// open transaction), and every use after finalizeAsync() (or after the database closed) throws.
class BetterSqlite3AdapterStatement {
  private isFinalized = false;

  constructor(
    private readonly preparedStatement: BetterSqlite3.Statement,
    private readonly readLastInsertRowIdAndChanges: () => SqliteRunResult,
    private readonly onFinalized: (statement: BetterSqlite3AdapterStatement) => void,
  ) {}

  async executeAsync<Row = SqliteRow>(
    ...params: SqliteVariadicBindParams
  ): Promise<SqliteExecuteResult<Row>> {
    this.ensureNotFinalized();
    const bindParams = normalizeBindParams(params);
    let rows: Row[] = [];
    let runResult: SqliteRunResult;
    if (this.preparedStatement.reader) {
      rows = this.preparedStatement.all(...bindParams).map(toExpoSqliteRow) as Row[];
      runResult = this.readLastInsertRowIdAndChanges();
    } else {
      const betterSqlite3RunResult = this.preparedStatement.run(...bindParams);
      runResult = {
        lastInsertRowId: Number(betterSqlite3RunResult.lastInsertRowid),
        changes: betterSqlite3RunResult.changes,
      };
    }
    return {
      ...runResult,
      getFirstAsync: async () => {
        this.ensureNotFinalized();
        return rows[0] ?? null;
      },
      getAllAsync: async () => {
        this.ensureNotFinalized();
        return rows;
      },
    };
  }

  async finalizeAsync(): Promise<void> {
    this.ensureNotFinalized();
    this.markFinalized();
  }

  /** Called by the database on close, like expo-sqlite finalizing orphaned statements. */
  markFinalized(): void {
    this.isFinalized = true;
    this.onFinalized(this);
  }

  private ensureNotFinalized(): void {
    if (this.isFinalized) throw new Error(ACCESS_CLOSED_RESOURCE_MESSAGE);
  }
}

class BetterSqlite3AdapterDatabase {
  readonly unfinalizedStatements = new Set<BetterSqlite3AdapterStatement>();
  private readonly connection: BetterSqlite3.Database;
  private hasRunNonKeyStatement = false;
  private encryptionKeyExpression: string | undefined;

  constructor(
    readonly databaseName: string,
    private readonly fileHadContentBeforeOpen: boolean,
  ) {
    const isInMemory = databaseName === IN_MEMORY_DATABASE_NAME;
    this.connection = new BetterSqlite3(
      isInMemory ? IN_MEMORY_DATABASE_NAME : getDatabaseFilePath(databaseName),
    );
  }

  async execAsync(source: string): Promise<void> {
    if (this.handleEncryptionPragma(source)) return;
    if (ANY_ENCRYPTION_KEY_PRAGMA_PATTERN.test(source)) {
      throw new Error('sqliteAdapter: send PRAGMA key on its own, as the first statement.');
    }
    this.verifyEncryptionKeyBeforeFirstStatement();
    this.connection.exec(source);
  }

  async runAsync(source: string, ...params: SqliteVariadicBindParams): Promise<SqliteRunResult> {
    if (this.handleEncryptionPragma(source)) return { lastInsertRowId: 0, changes: 0 };
    this.verifyEncryptionKeyBeforeFirstStatement();
    const runResult = this.connection.prepare(source).run(...normalizeBindParams(params));
    return { lastInsertRowId: Number(runResult.lastInsertRowid), changes: runResult.changes };
  }

  async prepareAsync(source: string): Promise<BetterSqlite3AdapterStatement> {
    if (
      ANY_ENCRYPTION_KEY_PRAGMA_PATTERN.test(source) ||
      CIPHER_VERSION_PRAGMA_PATTERN.test(source)
    ) {
      throw new Error('sqliteAdapter: cipher pragmas are not supported in prepared statements.');
    }
    this.verifyEncryptionKeyBeforeFirstStatement();
    const statement = new BetterSqlite3AdapterStatement(
      this.connection.prepare(source),
      () => this.readLastInsertRowIdAndChanges(),
      (finalizedStatement) => this.unfinalizedStatements.delete(finalizedStatement),
    );
    this.unfinalizedStatements.add(statement);
    return statement;
  }

  async getFirstAsync<Row = SqliteRow>(
    source: string,
    ...params: SqliteVariadicBindParams
  ): Promise<Row | null> {
    const allRows = await this.getAllAsync<Row>(source, ...params);
    return allRows[0] ?? null;
  }

  async getAllAsync<Row = SqliteRow>(
    source: string,
    ...params: SqliteVariadicBindParams
  ): Promise<Row[]> {
    if (CIPHER_VERSION_PRAGMA_PATTERN.test(source)) {
      return (
        simulatedCipherVersion === null ? [] : [{ cipher_version: simulatedCipherVersion }]
      ) as Row[];
    }
    if (this.handleEncryptionPragma(source)) return [];
    this.verifyEncryptionKeyBeforeFirstStatement();
    const statement = this.connection.prepare(source);
    const bindParams = normalizeBindParams(params);
    if (!statement.reader) {
      statement.run(...bindParams);
      return [];
    }
    return statement.all(...bindParams).map(toExpoSqliteRow) as Row[];
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    await this.runInTransaction('BEGIN', task);
  }

  // The real API runs the task on a separate connection; here the same connection is passed in.
  async withExclusiveTransactionAsync(
    task: (transaction: BetterSqlite3AdapterDatabase) => Promise<void>,
  ): Promise<void> {
    await this.runInTransaction('BEGIN EXCLUSIVE', () => task(this));
  }

  async isInTransactionAsync(): Promise<boolean> {
    return this.connection.inTransaction;
  }

  async closeAsync(): Promise<void> {
    for (const statement of [...this.unfinalizedStatements]) statement.markFinalized();
    this.connection.close();
    openConnectionsByDatabaseName.get(this.databaseName)?.delete(this);
  }

  private readLastInsertRowIdAndChanges(): SqliteRunResult {
    const row = this.connection
      .prepare('SELECT last_insert_rowid() AS lastInsertRowId, changes() AS changes')
      .get() as SqliteRunResult;
    return { lastInsertRowId: Number(row.lastInsertRowId), changes: row.changes };
  }

  private async runInTransaction(beginStatement: string, task: () => Promise<void>): Promise<void> {
    await this.execAsync(beginStatement);
    try {
      await task();
      this.connection.exec('COMMIT');
    } catch (taskError) {
      if (this.connection.inTransaction) this.connection.exec('ROLLBACK');
      throw taskError;
    }
  }

  /** Returns true when the statement was a cipher pragma that the adapter handled itself. */
  private handleEncryptionPragma(source: string): boolean {
    if (CIPHER_VERSION_PRAGMA_PATTERN.test(source)) return true;
    const keyMatch = ENCRYPTION_KEY_PRAGMA_PATTERN.exec(source);
    if (keyMatch === null) return false;
    if (this.hasRunNonKeyStatement) {
      throw new Error('sqliteAdapter: PRAGMA key must run before any other statement.');
    }
    this.encryptionKeyExpression = keyMatch[1];
    const appliedKeyExpressions = appliedEncryptionKeyExpressionsByDatabaseName.get(
      this.databaseName,
    );
    if (appliedKeyExpressions === undefined) {
      appliedEncryptionKeyExpressionsByDatabaseName.set(this.databaseName, [keyMatch[1]]);
    } else {
      appliedKeyExpressions.push(keyMatch[1]);
    }
    return true;
  }

  private verifyEncryptionKeyBeforeFirstStatement(): void {
    if (this.hasRunNonKeyStatement) return;
    this.hasRunNonKeyStatement = true;
    if (this.databaseName === IN_MEMORY_DATABASE_NAME) return;

    const fileEncryptionKeyExpression = encryptionKeyExpressionByDatabaseName.get(
      this.databaseName,
    );
    // A brand-new file takes the key of the connection that creates it.
    if (
      fileEncryptionKeyExpression === undefined &&
      !this.fileHadContentBeforeOpen &&
      this.encryptionKeyExpression !== undefined
    ) {
      encryptionKeyExpressionByDatabaseName.set(this.databaseName, this.encryptionKeyExpression);
      return;
    }
    if (fileEncryptionKeyExpression !== this.encryptionKeyExpression) {
      throw new Error('file is not a database');
    }
  }
}

async function openDatabaseAsync(databaseName: string): Promise<BetterSqlite3AdapterDatabase> {
  const fileHadContentBeforeOpen =
    databaseName !== IN_MEMORY_DATABASE_NAME &&
    existsSync(getDatabaseFilePath(databaseName)) &&
    statSync(getDatabaseFilePath(databaseName)).size > 0;
  const database = new BetterSqlite3AdapterDatabase(databaseName, fileHadContentBeforeOpen);
  const openConnections = openConnectionsByDatabaseName.get(databaseName) ?? new Set();
  openConnections.add(database);
  openConnectionsByDatabaseName.set(databaseName, openConnections);
  return database;
}

// Same failure modes as expo-sqlite: an open database or a missing file cannot be deleted.
async function deleteDatabaseAsync(databaseName: string): Promise<void> {
  if ((openConnectionsByDatabaseName.get(databaseName)?.size ?? 0) > 0) {
    throw new Error(
      `Unable to delete database ${databaseName} that is currently open. Close it prior to deletion`,
    );
  }
  if (databaseName === IN_MEMORY_DATABASE_NAME) return;
  const databaseFilePath = getDatabaseFilePath(databaseName);
  if (!existsSync(databaseFilePath)) {
    throw new Error(`Database ${databaseName} not found`);
  }
  for (const sidecarFileSuffix of SIDECAR_FILE_SUFFIXES) {
    rmSync(`${databaseFilePath}${sidecarFileSuffix}`, { force: true });
  }
  encryptionKeyExpressionByDatabaseName.delete(databaseName);
}

export const expoSqliteModuleMock = {
  __esModule: true,
  openDatabaseAsync,
  deleteDatabaseAsync,
};

export const sqliteAdapter = {
  DEFAULT_SIMULATED_CIPHER_VERSION,
  /** null simulates a build without SQLCipher (PRAGMA cipher_version returns no row). */
  setSimulatedCipherVersion(cipherVersion: string | null): void {
    simulatedCipherVersion = cipherVersion;
  },
  databaseFileExists(databaseName: string): boolean {
    return existsSync(getDatabaseFilePath(databaseName));
  },
  countOpenConnections(databaseName: string): number {
    return openConnectionsByDatabaseName.get(databaseName)?.size ?? 0;
  },
  /** Prepared statements not yet finalized, across this database's open connections. */
  countUnfinalizedStatements(databaseName: string): number {
    let unfinalizedStatementCount = 0;
    for (const connection of openConnectionsByDatabaseName.get(databaseName) ?? []) {
      unfinalizedStatementCount += connection.unfinalizedStatements.size;
    }
    return unfinalizedStatementCount;
  },
  /** Every `PRAGMA key` value sent for this database name, in order (e.g. `"x'ab12…'"`). */
  getAppliedEncryptionKeyExpressions(databaseName: string): readonly string[] {
    return appliedEncryptionKeyExpressionsByDatabaseName.get(databaseName) ?? [];
  },
  /** Closes every connection and deletes every database file. Runs after each test. */
  async reset(): Promise<void> {
    for (const openConnections of openConnectionsByDatabaseName.values()) {
      for (const connection of [...openConnections]) await connection.closeAsync();
    }
    openConnectionsByDatabaseName.clear();
    encryptionKeyExpressionByDatabaseName.clear();
    appliedEncryptionKeyExpressionsByDatabaseName.clear();
    simulatedCipherVersion = DEFAULT_SIMULATED_CIPHER_VERSION;
    if (temporaryDatabaseDirectory !== undefined) {
      rmSync(temporaryDatabaseDirectory, { recursive: true, force: true });
      temporaryDatabaseDirectory = undefined;
    }
  },
};
