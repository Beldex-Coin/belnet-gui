import { ipcMain } from 'electron';
import ElectronStore from 'electron-store';
import {
  IPC_SETTINGS_GET,
  IPC_SETTINGS_SET,
  PersistedSettings
} from './sharedIpc';

/**
 * Main-process home of the user settings (theme, auto-connect).
 * electron-store writes settings.json in the userData folder synchronously
 * and atomically, so a value set before quitting is on disk at the next
 * start, on every platform.
 */
let settingsStore: ElectronStore<PersistedSettings> | undefined;

const getSettingsStore = (): ElectronStore<PersistedSettings> => {
  if (!settingsStore) {
    settingsStore = new ElectronStore<PersistedSettings>({ name: 'settings' });
  }
  return settingsStore;
};

// only these keys and values are accepted from the renderer
const isValidSetting = (key: unknown, value: unknown): boolean =>
  (key === 'theme' && (value === 'light' || value === 'dark')) ||
  (key === 'autoConnect' && typeof value === 'boolean');

export const initializeSettingsIpc = (): void => {
  ipcMain.on(IPC_SETTINGS_GET, (event) => {
    try {
      event.returnValue = getSettingsStore().store;
    } catch (e) {
      console.info('could not read settings', e);
      event.returnValue = {};
    }
  });

  ipcMain.on(IPC_SETTINGS_SET, (_event, key: unknown, value: unknown) => {
    if (!isValidSetting(key, value)) {
      console.info('ignoring invalid setting', key, value);
      return;
    }
    try {
      getSettingsStore().set(key as keyof PersistedSettings, value as never);
    } catch (e) {
      console.info('could not save setting', key, e);
    }
  });
};
