// In-memory view of the user's preferences, backed by settingsStorage (kv-store). Hydrated
// synchronously at module load, so the first render and the first scan already see stored values.
// Setters write through to storage before updating the store, so a failed write throws and the UI
// never shows a value that was not saved.
import { create } from 'zustand';

import { getSettings, setSetting, type AppSettings } from '../storage/settingsStorage';

interface AppSettingsStore extends AppSettings {
  updateSetting: <Name extends keyof AppSettings>(
    settingName: Name,
    value: AppSettings[Name],
  ) => void;
  hydrateFromStorage: () => void;
}

const appSettingsStore = create<AppSettingsStore>()((setState) => ({
  ...getSettings(),
  updateSetting: (settingName, value) => {
    setSetting(settingName, value);
    setState({ [settingName]: value } as Pick<AppSettings, typeof settingName>);
  },
  hydrateFromStorage: () => setState(getSettings()),
}));

/**
 * React hook. Select the slice you render, e.g. `useAppSettings((settings) => settings.soundEnabled)`;
 * change a preference with `useAppSettings((settings) => settings.updateSetting)`.
 */
export const useAppSettings = appSettingsStore;

/** Current preferences outside React (e.g. the scan flow choosing feedback). */
export function getCurrentSettings(): AppSettings {
  const { soundEnabled, hapticsEnabled, keepAwakeEnabled, themePreference } =
    appSettingsStore.getState();
  return { soundEnabled, hapticsEnabled, keepAwakeEnabled, themePreference };
}

/** Re-reads every preference from storage. */
export function hydrateAppSettingsFromStorage(): void {
  appSettingsStore.getState().hydrateFromStorage();
}
