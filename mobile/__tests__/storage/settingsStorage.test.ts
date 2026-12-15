import { Storage } from 'expo-sqlite/kv-store';

import { keyValueStoreMock } from '../../test-support/keyValueStoreMock';
import { secureStoreMock } from '../../test-support/secureStoreMock';
import { sqliteAdapter } from '../../test-support/sqliteBetterSqlite3Adapter';
import {
  closeDatabase,
  DATABASE_FILE_NAME,
  deleteDatabaseAndKey,
  openEncryptedDatabase,
} from '../../src/storage/database';
import { replaceRoster } from '../../src/storage/rosterRepository';
import { loadDeviceCredentials, saveDeviceCredentials } from '../../src/storage/secureCredentials';
import {
  DEFAULT_APP_SETTINGS,
  detectReinstallAndClearKeychain,
  getSettings,
  hasCompletedFirstRun,
  isRevokedNoticePending,
  markFirstRunCompleted,
  setRevokedNoticePending,
  setSetting,
} from '../../src/storage/settingsStorage';

const SAMPLE_CREDENTIALS = {
  scannerUuid: '00000000-0000-4000-8000-000000000001',
  authenticationToken: 'sample-device-credential',
};

describe('settingsStorage', () => {
  afterEach(async () => {
    await closeDatabase();
  });

  describe('settings', () => {
    it('returns the defaults when nothing is stored', () => {
      expect(getSettings()).toEqual({
        soundEnabled: true,
        hapticsEnabled: true,
        keepAwakeEnabled: false,
        themePreference: 'system',
      });
      expect(getSettings()).toEqual(DEFAULT_APP_SETTINGS);
    });

    it('persists each setting', () => {
      setSetting('soundEnabled', false);
      setSetting('hapticsEnabled', false);
      setSetting('keepAwakeEnabled', true);
      setSetting('themePreference', 'dark');

      expect(getSettings()).toEqual({
        soundEnabled: false,
        hapticsEnabled: false,
        keepAwakeEnabled: true,
        themePreference: 'dark',
      });
    });

    it('falls back to the default for an unreadable stored value', () => {
      Storage.setItemSync('settings.themePreference', JSON.stringify('purple'));
      Storage.setItemSync('settings.soundEnabled', '{not json');

      expect(getSettings().themePreference).toBe('system');
      expect(getSettings().soundEnabled).toBe(true);
    });

    it('survives a database wipe', async () => {
      setSetting('keepAwakeEnabled', true);
      await openEncryptedDatabase();
      await replaceRoster([], { validUntil: '2026-12-20', syncedAt: '2026-12-15' });

      await deleteDatabaseAndKey();

      expect(getSettings().keepAwakeEnabled).toBe(true);
    });

    it('stores only preference values, no personal data', () => {
      setSetting('themePreference', 'light');
      markFirstRunCompleted();

      expect(keyValueStoreMock.getAllItems()).toEqual({
        'settings.themePreference': '"light"',
        first_run_completed: '1',
      });
    });
  });

  describe('revoked notice flag', () => {
    it('is not pending by default', () => {
      expect(isRevokedNoticePending()).toBe(false);
    });

    it('persists as a bare flag (no personal data) and can be cleared', () => {
      setRevokedNoticePending(true);

      expect(isRevokedNoticePending()).toBe(true);
      expect(keyValueStoreMock.getAllItems()).toEqual({ revoked_notice_pending: '1' });

      setRevokedNoticePending(false);

      expect(isRevokedNoticePending()).toBe(false);
      expect(keyValueStoreMock.getAllItems()).toEqual({});
    });

    it('survives a database wipe', async () => {
      setRevokedNoticePending(true);
      await openEncryptedDatabase();

      await deleteDatabaseAndKey();

      expect(isRevokedNoticePending()).toBe(true);
    });
  });

  describe('first run and reinstall detection', () => {
    it('tracks the first-run flag', () => {
      expect(hasCompletedFirstRun()).toBe(false);

      markFirstRunCompleted();

      expect(hasCompletedFirstRun()).toBe(true);
    });

    it('on a reinstall clears stale Keychain items and any leftover database', async () => {
      await saveDeviceCredentials(SAMPLE_CREDENTIALS);
      await openEncryptedDatabase();
      await replaceRoster([], { validUntil: '2026-12-20', syncedAt: '2026-12-15' });
      await closeDatabase();

      expect(await detectReinstallAndClearKeychain()).toBe(true);

      expect(secureStoreMock.listStorageKeys()).toEqual([]);
      expect(sqliteAdapter.databaseFileExists(DATABASE_FILE_NAME)).toBe(false);
      expect(hasCompletedFirstRun()).toBe(true);
    });

    it('works on a clean first install with nothing to clear', async () => {
      await expect(detectReinstallAndClearKeychain()).resolves.toBe(true);
      expect(hasCompletedFirstRun()).toBe(true);
    });

    it('leaves credentials alone once the first run is recorded', async () => {
      markFirstRunCompleted();
      await saveDeviceCredentials(SAMPLE_CREDENTIALS);

      expect(await detectReinstallAndClearKeychain()).toBe(false);

      expect(await loadDeviceCredentials()).toEqual(SAMPLE_CREDENTIALS);
    });

    it('keeps the flag unset when clearing fails, so the next launch retries', async () => {
      await saveDeviceCredentials(SAMPLE_CREDENTIALS);
      secureStoreMock.failNextOperation(new Error('Keychain unavailable'));

      await expect(detectReinstallAndClearKeychain()).rejects.toThrow('Keychain unavailable');

      expect(hasCompletedFirstRun()).toBe(false);
    });
  });
});
