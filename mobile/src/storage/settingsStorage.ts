// User preferences and the first-run flag, in the unencrypted kv-store (never personal data).
// Wipes do not touch this store, so preferences survive revocation and deactivation.
import { Storage } from 'expo-sqlite/kv-store';

import { logger } from '../logging/logger';
import { deleteDatabaseAndKey } from './database';
import { clearAllKeychainItems } from './secureCredentials';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface AppSettings {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  keepAwakeEnabled: boolean;
  themePreference: ThemePreference;
}

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = {
  soundEnabled: true,
  hapticsEnabled: true,
  keepAwakeEnabled: false,
  themePreference: 'system',
};

const SETTING_STORAGE_KEY_PREFIX = 'settings.';
const FIRST_RUN_COMPLETED_STORAGE_KEY = 'first_run_completed';
const FIRST_RUN_COMPLETED_VALUE = '1';
const REVOKED_NOTICE_PENDING_STORAGE_KEY = 'revoked_notice_pending';
const REVOKED_NOTICE_PENDING_VALUE = '1';
const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const SETTING_VALUE_VALIDATORS: { [Name in keyof AppSettings]: (value: unknown) => boolean } = {
  soundEnabled: isBoolean,
  hapticsEnabled: isBoolean,
  keepAwakeEnabled: isBoolean,
  themePreference: (value) => THEME_PREFERENCES.includes(value as ThemePreference),
};

function parseStoredJson(storedText: string): unknown {
  try {
    return JSON.parse(storedText);
  } catch {
    return undefined;
  }
}

// An unreadable preference must not block scanning, so it falls back to its default (logged).
function readSetting<Name extends keyof AppSettings>(settingName: Name): AppSettings[Name] {
  const storedText = Storage.getItemSync(SETTING_STORAGE_KEY_PREFIX + settingName);
  if (storedText === null) return DEFAULT_APP_SETTINGS[settingName];
  const storedValue = parseStoredJson(storedText);
  if (!SETTING_VALUE_VALIDATORS[settingName](storedValue)) {
    logger.warn('storage.setting_invalid_using_default', { settingName });
    return DEFAULT_APP_SETTINGS[settingName];
  }
  return storedValue as AppSettings[Name];
}

export function getSettings(): AppSettings {
  return {
    soundEnabled: readSetting('soundEnabled'),
    hapticsEnabled: readSetting('hapticsEnabled'),
    keepAwakeEnabled: readSetting('keepAwakeEnabled'),
    themePreference: readSetting('themePreference'),
  };
}

export function setSetting<Name extends keyof AppSettings>(
  settingName: Name,
  value: AppSettings[Name],
): void {
  Storage.setItemSync(SETTING_STORAGE_KEY_PREFIX + settingName, JSON.stringify(value));
}

export function hasCompletedFirstRun(): boolean {
  return Storage.getItemSync(FIRST_RUN_COMPLETED_STORAGE_KEY) === FIRST_RUN_COMPLETED_VALUE;
}

export function markFirstRunCompleted(): void {
  Storage.setItemSync(FIRST_RUN_COMPLETED_STORAGE_KEY, FIRST_RUN_COMPLETED_VALUE);
}

/**
 * True after a revocation wipe until the user starts a new activation, so a relaunch still shows
 * Access Revoked instead of onboarding (the wipe deleted everything else). A flag only, no PII.
 */
export function isRevokedNoticePending(): boolean {
  return Storage.getItemSync(REVOKED_NOTICE_PENDING_STORAGE_KEY) === REVOKED_NOTICE_PENDING_VALUE;
}

export function setRevokedNoticePending(isRevokedNoticePendingNow: boolean): void {
  if (isRevokedNoticePendingNow) {
    Storage.setItemSync(REVOKED_NOTICE_PENDING_STORAGE_KEY, REVOKED_NOTICE_PENDING_VALUE);
  } else {
    Storage.removeItemSync(REVOKED_NOTICE_PENDING_STORAGE_KEY);
  }
}

/**
 * Run once at startup, before reading credentials. The kv-store is deleted with the app but the
 * iOS Keychain is not, so a missing flag means a fresh install: stale credentials and the old DB
 * key are cleared (with any leftover DB file). Returns true when it cleared.
 */
export async function detectReinstallAndClearKeychain(): Promise<boolean> {
  if (hasCompletedFirstRun()) return false;
  await deleteDatabaseAndKey();
  await clearAllKeychainItems();
  markFirstRunCompleted();
  logger.info('storage.first_run_keychain_cleared');
  return true;
}
