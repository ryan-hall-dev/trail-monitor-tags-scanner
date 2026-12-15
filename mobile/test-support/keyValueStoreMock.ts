// In-memory stand-in for expo-sqlite/kv-store (the unencrypted settings store), wired up in
// jest.setup.ts. Stores are keyed by database name, so separate SQLiteStorage instances on the same
// name share data, as they do on device.
type SetItemValue = string | ((previousValue: string | null) => string);

const DEFAULT_KEY_VALUE_DATABASE_NAME = 'ExpoSQLiteStorage';
const itemsByDatabaseName = new Map<string, Map<string, string>>();

class MockSQLiteStorage {
  constructor(private readonly databaseName: string) {}

  private get items(): Map<string, string> {
    let items = itemsByDatabaseName.get(this.databaseName);
    if (items === undefined) {
      items = new Map();
      itemsByDatabaseName.set(this.databaseName, items);
    }
    return items;
  }

  getItemSync(key: string): string | null {
    return this.items.get(key) ?? null;
  }

  setItemSync(key: string, value: SetItemValue): void {
    const nextValue = typeof value === 'function' ? value(this.getItemSync(key)) : value;
    if (typeof nextValue !== 'string') {
      throw new Error('kv-store mock: values must be strings.');
    }
    this.items.set(key, nextValue);
  }

  removeItemSync(key: string): boolean {
    return this.items.delete(key);
  }

  getAllKeysSync(): string[] {
    return [...this.items.keys()];
  }

  clearSync(): boolean {
    this.items.clear();
    return true;
  }

  async getItemAsync(key: string): Promise<string | null> {
    return this.getItemSync(key);
  }

  async setItemAsync(key: string, value: SetItemValue): Promise<void> {
    this.setItemSync(key, value);
  }

  async removeItemAsync(key: string): Promise<boolean> {
    return this.removeItemSync(key);
  }

  async getAllKeysAsync(): Promise<string[]> {
    return this.getAllKeysSync();
  }

  async clearAsync(): Promise<boolean> {
    return this.clearSync();
  }
}

const defaultStorage = new MockSQLiteStorage(DEFAULT_KEY_VALUE_DATABASE_NAME);

export const keyValueStoreModuleMock = {
  __esModule: true,
  SQLiteStorage: MockSQLiteStorage,
  Storage: defaultStorage,
  AsyncStorage: defaultStorage,
  default: defaultStorage,
};

export const keyValueStoreMock = {
  /** Snapshot of a store's contents, e.g. to assert that settings hold no personal data. */
  getAllItems(databaseName = DEFAULT_KEY_VALUE_DATABASE_NAME): Record<string, string> {
    return Object.fromEntries(itemsByDatabaseName.get(databaseName) ?? []);
  },
  reset(): void {
    itemsByDatabaseName.clear();
  },
};
