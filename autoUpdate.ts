import { app, dialog, shell } from 'electron';
import { autoUpdater, UpdateInfo, ProgressInfo } from 'electron-updater';
import fs from 'fs';
import path from 'path';
import { logLineToAppSide } from './ipcNode';
import { markShouldQuit } from './windowState';

/**
 * Auto-update from the GitHub releases of Beldex-Coin/belnet-gui
 * (package.json -> build.publish), using electron-updater.
 *
 * What each build can do:
 * - Windows installer (NSIS):   download, then install + relaunch on restart
 * - Linux AppImage:             download, then swap the AppImage on restart
 * - Linux .deb:                 download, then `pkexec dpkg -i` on restart
 *                               (the system asks for the admin password)
 * - Windows portable .exe,
 *   other Linux installs, macOS: cannot replace themselves -> the user is
 *                               told a new version exists, with a link to it
 * - running from source:        off
 *
 * Each GitHub release must carry the files electron-builder writes next to the
 * installers: latest.yml (Windows) and latest-linux.yml (Linux) plus the
 * .blockmap files. `yarn publish` uploads them; when uploading by hand,
 * upload them too, or installed apps never see the release.
 */

const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FIRST_CHECK_DELAY_MS = 30 * 1000; // let belnet start first
const RELEASES_URL = 'https://github.com/Beldex-Coin/belnet-gui/releases/latest';

type UpdateMode = 'install' | 'notify' | 'off';

let checkTimer: NodeJS.Timeout | null = null;
let updateFound = false; // stop checking once a newer version is known
let lastErrorLogged = '';
let lastProgressStep = -1;

const log = (line: string): void => {
  console.info(`[auto-update] ${line}`);
  try {
    logLineToAppSide(`Auto-update: ${line}`);
  } catch (e) {
    // window not ready yet: the console line is enough
  }
};

const isDebInstall = (): boolean => {
  try {
    const packageType = path.join(process.resourcesPath, 'package-type');
    return fs.readFileSync(packageType, 'utf8').trim() === 'deb';
  } catch (e) {
    return false;
  }
};

const getUpdateMode = (): { mode: UpdateMode; reason: string } => {
  if (!app.isPackaged) {
    return { mode: 'off', reason: 'running from source' };
  }
  if (process.env.DISABLE_AUTO_UPDATE) {
    return { mode: 'off', reason: 'DISABLE_AUTO_UPDATE is set' };
  }
  if (process.platform === 'win32') {
    return process.env.PORTABLE_EXECUTABLE_DIR
      ? { mode: 'notify', reason: 'the portable build cannot update itself' }
      : { mode: 'install', reason: 'Windows installer' };
  }
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) {
      return { mode: 'install', reason: 'AppImage' };
    }
    if (isDebInstall()) {
      return { mode: 'install', reason: '.deb package' };
    }
    return { mode: 'notify', reason: 'this Linux install cannot update itself' };
  }
  // no signed macOS build: Squirrel.Mac refuses unsigned updates
  return { mode: 'notify', reason: 'this platform cannot update itself' };
};

const stopChecks = (): void => {
  if (checkTimer) {
    clearInterval(checkTimer);
    checkTimer = null;
  }
};

const checkNow = (): void => {
  if (updateFound) {
    return;
  }
  autoUpdater.checkForUpdates().catch(() => {
    // reported once through the 'error' event below
  });
};

const askToDownloadManually = (info: UpdateInfo): void => {
  void dialog
    .showMessageBox({
      type: 'info',
      buttons: ['Download', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update available',
      message: `Belnet GUI ${info.version} is available.`,
      detail: `You have ${app.getVersion()}. This copy cannot update itself; download the new version from GitHub.`
    })
    .then(({ response }) => {
      if (response === 0) {
        void shell.openExternal(RELEASES_URL);
      }
    });
};

const askToRestart = (info: UpdateInfo): void => {
  void dialog
    .showMessageBox({
      type: 'info',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update ready',
      message: `Belnet GUI ${info.version} has been downloaded.`,
      detail:
        process.platform === 'linux' && !process.env.APPIMAGE
          ? 'Restart to install it. Your system will ask for the administrator password.'
          : 'Restart to install it, or it will be installed the next time you quit Belnet GUI.'
    })
    .then(({ response }) => {
      if (response !== 0) {
        log(`${info.version} will be installed when the app quits`);
        return;
      }
      log(`restarting to install ${info.version}`);
      // let the window close instead of hiding to the tray; before-quit then
      // stops belnet as on a normal quit
      markShouldQuit();
      // silent install, then start the new version (Windows); ignored elsewhere
      autoUpdater.quitAndInstall(true, true);
    });
};

/** Call once, after the main window exists. */
export function startAutoUpdate(): void {
  const { mode, reason } = getUpdateMode();
  if (mode === 'off') {
    console.info(`[auto-update] off: ${reason}`);
    return;
  }
  log(`${mode === 'install' ? 'enabled' : 'notify only'} (${reason}), current version ${app.getVersion()}`);

  autoUpdater.logger = null; // our own log lines below; no duplicate console noise
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.autoDownload = mode === 'install';
  // "Later" still gets the update on the next quit
  autoUpdater.autoInstallOnAppQuit = mode === 'install';

  autoUpdater.on('update-available', (info: UpdateInfo) => {
    updateFound = true;
    stopChecks();
    log(`version ${info.version} found${mode === 'install' ? ', downloading' : ''}`);
    if (mode === 'notify') {
      askToDownloadManually(info);
    }
  });

  autoUpdater.on('update-not-available', () => {
    lastErrorLogged = '';
  });

  autoUpdater.on('download-progress', (progress: ProgressInfo) => {
    const step = Math.floor(progress.percent / 25); // log at 25/50/75%
    if (step > lastProgressStep && step > 0 && step < 4) {
      lastProgressStep = step;
      log(`downloaded ${step * 25}%`);
    }
  });

  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    log(`version ${info.version} downloaded`);
    askToRestart(info);
  });

  autoUpdater.on('error', (error: Error) => {
    const message = error?.message?.split('\n')[0] || String(error);
    // offline or GitHub unreachable: log once, not every 6 hours
    if (message !== lastErrorLogged) {
      lastErrorLogged = message;
      log(`error: ${message}`);
    }
    if (updateFound && mode === 'install') {
      // the download failed: allow the next periodic check to try again
      updateFound = false;
      lastProgressStep = -1;
      if (!checkTimer) {
        checkTimer = setInterval(checkNow, UPDATE_CHECK_INTERVAL_MS);
      }
    }
  });

  setTimeout(checkNow, FIRST_CHECK_DELAY_MS);
  checkTimer = setInterval(checkNow, UPDATE_CHECK_INTERVAL_MS);
}
