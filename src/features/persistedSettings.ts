import Electron from 'electron';
import {
  IPC_SETTINGS_GET,
  IPC_SETTINGS_SET,
  PersistedSettings
} from '../../sharedIpc';

const { ipcRenderer } = Electron;

// where auto-connect was kept before settings moved to the main process
const LEGACY_AUTO_CONNECT_KEY = 'belnet-gui.autoConnect';

let cache: PersistedSettings | undefined;

const loadSettings = (): PersistedSettings => {
  if (cache) {
    return cache;
  }
  try {
    cache = (ipcRenderer.sendSync(IPC_SETTINGS_GET) as PersistedSettings) || {};
  } catch (e) {
    console.info('could not read settings', e);
    cache = {};
  }
  // one-time move of an auto-connect choice saved by an earlier version
  if (cache.autoConnect === undefined) {
    try {
      const legacy = window.localStorage.getItem(LEGACY_AUTO_CONNECT_KEY);
      if (legacy === 'true' || legacy === 'false') {
        saveSetting('autoConnect', legacy === 'true');
        window.localStorage.removeItem(LEGACY_AUTO_CONNECT_KEY);
      }
    } catch (e) {
      // no localStorage: nothing to migrate
    }
  }
  return cache;
};

export const readSetting = <K extends keyof PersistedSettings>(
  key: K
): PersistedSettings[K] => loadSettings()[key];

export function saveSetting<K extends keyof PersistedSettings>(
  key: K,
  value: NonNullable<PersistedSettings[K]>
): void {
  cache = { ...(cache || {}), [key]: value };
  try {
    ipcRenderer.send(IPC_SETTINGS_SET, key, value);
  } catch (e) {
    console.info('could not save setting', key, e);
  }
}
