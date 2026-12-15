// Keychain-backed secrets (ADR 0001): the device credentials from activation and the random
// SQLCipher key. Every item is written with WHEN_UNLOCKED_THIS_DEVICE_ONLY, so it is unreadable
// while the phone is locked and never leaves the device in a backup.
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export interface DeviceCredentials {
  scannerUuid: string;
  authenticationToken: string;
}

export class CorruptDatabaseKeyError extends Error {
  name = 'CorruptDatabaseKeyError';
  constructor() {
    super('The stored database key is not 64 lowercase hex characters. Wipe the device storage.');
  }
}

const SECURE_STORE_ITEM_NAMES = {
  scannerUuid: 'tmt.scanner_uuid',
  authenticationToken: 'tmt.authentication_token',
  databaseKey: 'tmt.database_key',
} as const;

const DATABASE_KEY_BYTE_COUNT = 32;
const DATABASE_KEY_HEX_PATTERN = /^[0-9a-f]{64}$/;

function getSecureStoreOptions(): SecureStore.SecureStoreOptions {
  return { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
}

function readSecureItem(itemName: string): Promise<string | null> {
  return SecureStore.getItemAsync(itemName, getSecureStoreOptions());
}

function writeSecureItem(itemName: string, value: string): Promise<void> {
  return SecureStore.setItemAsync(itemName, value, getSecureStoreOptions());
}

function deleteSecureItem(itemName: string): Promise<void> {
  return SecureStore.deleteItemAsync(itemName, getSecureStoreOptions());
}

export async function saveDeviceCredentials(credentials: DeviceCredentials): Promise<void> {
  await writeSecureItem(SECURE_STORE_ITEM_NAMES.scannerUuid, credentials.scannerUuid);
  await writeSecureItem(
    SECURE_STORE_ITEM_NAMES.authenticationToken,
    credentials.authenticationToken,
  );
}

/**
 * Returns null unless both the scanner UUID and the token are present. A half-written pair only
 * happens after an interrupted activation or wipe, and the device cannot authenticate with it.
 */
export async function loadDeviceCredentials(): Promise<DeviceCredentials | null> {
  const scannerUuid = await readSecureItem(SECURE_STORE_ITEM_NAMES.scannerUuid);
  const authenticationToken = await readSecureItem(SECURE_STORE_ITEM_NAMES.authenticationToken);
  if (scannerUuid === null || authenticationToken === null) return null;
  return { scannerUuid, authenticationToken };
}

export async function deleteDeviceCredentials(): Promise<void> {
  await deleteSecureItem(SECURE_STORE_ITEM_NAMES.authenticationToken);
  await deleteSecureItem(SECURE_STORE_ITEM_NAMES.scannerUuid);
}

/** The stored SQLCipher key as 64 lowercase hex characters, or null if none is stored. */
export async function readDatabaseKey(): Promise<string | null> {
  const storedHexKey = await readSecureItem(SECURE_STORE_ITEM_NAMES.databaseKey);
  if (storedHexKey === null) return null;
  if (!DATABASE_KEY_HEX_PATTERN.test(storedHexKey)) throw new CorruptDatabaseKeyError();
  return storedHexKey;
}

/** Generates a new random 32-byte key, stores it (replacing any previous key) and returns it. */
export async function createAndStoreDatabaseKey(): Promise<string> {
  const randomKeyBytes = await Crypto.getRandomBytesAsync(DATABASE_KEY_BYTE_COUNT);
  const hexKey = Array.from(randomKeyBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  await writeSecureItem(SECURE_STORE_ITEM_NAMES.databaseKey, hexKey);
  return hexKey;
}

/** Presence check without validation, for interrupted-wipe recovery (a corrupt key counts). */
export async function hasDatabaseKey(): Promise<boolean> {
  return (await readSecureItem(SECURE_STORE_ITEM_NAMES.databaseKey)) !== null;
}

export async function deleteDatabaseKey(): Promise<void> {
  await deleteSecureItem(SECURE_STORE_ITEM_NAMES.databaseKey);
}

/** Removes every Keychain item the app owns. The Keychain survives an uninstall on iOS. */
export async function clearAllKeychainItems(): Promise<void> {
  await deleteDeviceCredentials();
  await deleteDatabaseKey();
}
