import { secureStoreMock } from '../../test-support/secureStoreMock';
import {
  clearAllKeychainItems,
  CorruptDatabaseKeyError,
  createAndStoreDatabaseKey,
  deleteDatabaseKey,
  deleteDeviceCredentials,
  hasDatabaseKey,
  loadDeviceCredentials,
  readDatabaseKey,
  saveDeviceCredentials,
} from '../../src/storage/secureCredentials';

const SAMPLE_CREDENTIALS = {
  scannerUuid: '00000000-0000-4000-8000-000000000001',
  authenticationToken: 'sample-device-credential',
};

describe('secureCredentials', () => {
  it('saves and loads the device credentials', async () => {
    await saveDeviceCredentials(SAMPLE_CREDENTIALS);

    expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
  });

  it('stores every item with WHEN_UNLOCKED_THIS_DEVICE_ONLY', async () => {
    await saveDeviceCredentials(SAMPLE_CREDENTIALS);
    await createAndStoreDatabaseKey();

    const storageKeys = secureStoreMock.listStorageKeys();
    expect(storageKeys).toHaveLength(3);
    for (const storageKey of storageKeys) {
      const itemName = storageKey.split('::')[1];
      expect(secureStoreMock.getStoredItem(itemName)?.options.keychainAccessible).toBe(
        secureStoreMock.constants.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      );
    }
  });

  it('returns null when no credentials or only half of them are stored', async () => {
    expect(await loadDeviceCredentials()).toBeNull();

    await saveDeviceCredentials(SAMPLE_CREDENTIALS);
    await deleteDeviceCredentials();
    expect(await loadDeviceCredentials()).toBeNull();
    expect(secureStoreMock.listStorageKeys()).toEqual([]);
  });

  it('creates a random 64-character lowercase hex database key', async () => {
    const firstHexKey = await createAndStoreDatabaseKey();
    expect(firstHexKey).toMatch(/^[0-9a-f]{64}$/);
    expect(await readDatabaseKey()).toBe(firstHexKey);
    expect(await hasDatabaseKey()).toBe(true);

    const secondHexKey = await createAndStoreDatabaseKey();
    expect(secondHexKey).not.toBe(firstHexKey);
  });

  it('returns null for a missing key and fails fast on a corrupt one', async () => {
    expect(await readDatabaseKey()).toBeNull();
    expect(await hasDatabaseKey()).toBe(false);

    await createAndStoreDatabaseKey();
    const storedItem = secureStoreMock.getStoredItem('tmt.database_key');
    if (storedItem === undefined) throw new Error('expected a stored key');
    storedItem.value = storedItem.value.toUpperCase();

    await expect(readDatabaseKey()).rejects.toBeInstanceOf(CorruptDatabaseKeyError);
    expect(await hasDatabaseKey()).toBe(true);

    await deleteDatabaseKey();
    expect(await hasDatabaseKey()).toBe(false);
  });

  it('clearAllKeychainItems removes credentials and the database key', async () => {
    await saveDeviceCredentials(SAMPLE_CREDENTIALS);
    await createAndStoreDatabaseKey();

    await clearAllKeychainItems();

    expect(secureStoreMock.listStorageKeys()).toEqual([]);
  });

  it('propagates Keychain failures instead of hiding them', async () => {
    secureStoreMock.failNextOperation(new Error('User interaction is not allowed.'));

    await expect(loadDeviceCredentials()).rejects.toThrow('User interaction is not allowed.');
  });
});
