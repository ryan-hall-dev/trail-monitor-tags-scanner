// In-memory stand-in for expo-secure-store, wired up in jest.setup.ts. Tests use `secureStoreMock`
// to inspect what was stored and with which Keychain accessibility option.
import type { SecureStoreOptions } from 'expo-secure-store';

// Distinct values so tests can tell the options apart. They do not match the native constants.
const KEYCHAIN_ACCESSIBILITY_CONSTANTS = {
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  ALWAYS: 2,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 3,
  ALWAYS_THIS_DEVICE_ONLY: 4,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
} as const;

const DEFAULT_KEYCHAIN_SERVICE = 'app';
const VALID_SECURE_STORE_KEY_PATTERN = /^[\w.-]+$/;

interface StoredSecureItem {
  value: string;
  options: SecureStoreOptions;
}

const storedItemsByServiceAndKey = new Map<string, StoredSecureItem>();
let nextOperationError: Error | undefined;

function buildStorageKey(key: string, options: SecureStoreOptions | undefined): string {
  if (typeof key !== 'string' || !VALID_SECURE_STORE_KEY_PATTERN.test(key)) {
    throw new Error(
      'Invalid key provided to SecureStore. Keys must not be empty and contain only alphanumeric characters, ".", "-", and "_".',
    );
  }
  return `${options?.keychainService ?? DEFAULT_KEYCHAIN_SERVICE}::${key}`;
}

function throwQueuedOperationErrorIfAny(): void {
  if (nextOperationError !== undefined) {
    const queuedError = nextOperationError;
    nextOperationError = undefined;
    throw queuedError;
  }
}

function setItem(key: string, value: string, options: SecureStoreOptions = {}): void {
  const storageKey = buildStorageKey(key, options);
  if (typeof value !== 'string') {
    throw new Error(
      'Invalid value provided to SecureStore. Values must be strings; consider JSON-encoding your values if they are serializable.',
    );
  }
  throwQueuedOperationErrorIfAny();
  storedItemsByServiceAndKey.set(storageKey, { value, options: { ...options } });
}

function getItem(key: string, options: SecureStoreOptions = {}): string | null {
  const storageKey = buildStorageKey(key, options);
  throwQueuedOperationErrorIfAny();
  return storedItemsByServiceAndKey.get(storageKey)?.value ?? null;
}

function deleteItem(key: string, options: SecureStoreOptions = {}): void {
  const storageKey = buildStorageKey(key, options);
  throwQueuedOperationErrorIfAny();
  storedItemsByServiceAndKey.delete(storageKey);
}

export const secureStoreModuleMock = {
  __esModule: true,
  ...KEYCHAIN_ACCESSIBILITY_CONSTANTS,
  isAvailableAsync: async () => true,
  canUseBiometricAuthentication: () => true,
  setItem,
  getItem,
  setItemAsync: async (key: string, value: string, options?: SecureStoreOptions) =>
    setItem(key, value, options),
  getItemAsync: async (key: string, options?: SecureStoreOptions) => getItem(key, options),
  deleteItemAsync: async (key: string, options?: SecureStoreOptions) => deleteItem(key, options),
};

export const secureStoreMock = {
  constants: KEYCHAIN_ACCESSIBILITY_CONSTANTS,
  /** Returns the stored value and the options it was written with, or undefined. */
  getStoredItem(key: string, keychainService = DEFAULT_KEYCHAIN_SERVICE) {
    return storedItemsByServiceAndKey.get(`${keychainService}::${key}`);
  },
  /** Lists stored keys as `<keychainService>::<key>`. */
  listStorageKeys(): string[] {
    return [...storedItemsByServiceAndKey.keys()];
  },
  /** Makes the next get/set/delete call throw, e.g. to simulate a locked Keychain. */
  failNextOperation(error: Error): void {
    nextOperationError = error;
  },
  reset(): void {
    storedItemsByServiceAndKey.clear();
    nextOperationError = undefined;
  },
};
