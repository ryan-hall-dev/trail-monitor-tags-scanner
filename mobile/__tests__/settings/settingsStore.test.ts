import { act, renderHook } from '@testing-library/react-native';
import { Storage } from 'expo-sqlite/kv-store';

import {
  getCurrentSettings,
  hydrateAppSettingsFromStorage,
  useAppSettings,
} from '../../src/settings/settingsStore';
import { DEFAULT_APP_SETTINGS, getSettings, setSetting } from '../../src/storage/settingsStorage';

describe('settingsStore', () => {
  beforeEach(() => {
    // jest.setup resets the kv-store before each test; bring the module-level store in line.
    hydrateAppSettingsFromStorage();
  });

  it('starts from the stored defaults', () => {
    expect(getCurrentSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('hydrates from previously stored preferences', () => {
    setSetting('soundEnabled', false);
    setSetting('themePreference', 'dark');

    hydrateAppSettingsFromStorage();

    expect(getCurrentSettings()).toEqual({
      ...DEFAULT_APP_SETTINGS,
      soundEnabled: false,
      themePreference: 'dark',
    });
  });

  it('persists each change to storage and updates the current settings', () => {
    const { updateSetting } = useAppSettings.getState();

    updateSetting('hapticsEnabled', false);
    updateSetting('keepAwakeEnabled', true);

    expect(getCurrentSettings()).toMatchObject({ hapticsEnabled: false, keepAwakeEnabled: true });
    expect(getSettings()).toMatchObject({ hapticsEnabled: false, keepAwakeEnabled: true });
  });

  it('keeps the toggles independent', () => {
    useAppSettings.getState().updateSetting('soundEnabled', false);

    expect(getCurrentSettings()).toMatchObject({ soundEnabled: false, hapticsEnabled: true });
  });

  it('re-renders hook subscribers when a preference changes', async () => {
    const { result } = await renderHook(() => useAppSettings((settings) => settings.soundEnabled));
    expect(result.current).toBe(true);

    await act(async () => useAppSettings.getState().updateSetting('soundEnabled', false));

    expect(result.current).toBe(false);
  });

  it('does not update the store when the write to storage fails', () => {
    const writeSpy = jest.spyOn(Storage, 'setItemSync').mockImplementation(() => {
      throw new Error('disk full');
    });

    expect(() => useAppSettings.getState().updateSetting('soundEnabled', false)).toThrow();
    expect(getCurrentSettings().soundEnabled).toBe(true);

    writeSpy.mockRestore();
  });
});
