/* eslint-disable @typescript-eslint/no-explicit-any */
import { app, BrowserWindow, screen, Tray, dialog, session } from 'electron';
import { initializeIpcNodeSide, logLineToAppSide } from './ipcNode';
import { doStopBelnetProcess } from './belnetProcessManager';
import { closeRpcConnection } from './belnetRpcCall';
import { createTrayIcon } from './trayIcon';
import  { autoUpdater } from "electron-updater";

import { markShouldQuit, shouldQuit } from './windowState';
import ElectronStore from 'electron-store';
import { initializeSettingsIpc } from './settingsStore';

// before any window exists: the renderer reads the settings synchronously
// while its redux store is created
initializeSettingsIpc();

const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
let updateInterval: NodeJS.Timeout | null = null;
let updateDialogShown = false;
let store: ElectronStore | undefined;
const configScreenIndex = 'SCREEN_INDEX';

let mainWindow: BrowserWindow | null;
let tray: Tray | null = null;
let ready = false;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function getTrayIcon(): Tray | null {
  return tray;
}

async function createWindow() {
  if (!store) {
    store = new ElectronStore();
  }

  let validScreenIndexToUse: number | undefined;

  const allDisplays = screen.getAllDisplays();
  if (store.has(configScreenIndex)) {
    const screenIndexFromStore = store.get(configScreenIndex) as
      | number
      | undefined;

    if (
      screenIndexFromStore !== undefined &&
      allDisplays.length <= screenIndexFromStore
    ) {
      validScreenIndexToUse = screenIndexFromStore;
    }
  }
  const openDevTools = false;

  const isDev = process.env.NODE_ENV === 'development';
  const indexToUse = validScreenIndexToUse || 0;
  const bounds = allDisplays[indexToUse].bounds;


  const width =  421;
  const height = 800;
  // let appIcon = "./build/256x256.png";
  // const WIN = 'win32';

  // if (process.platform === WIN) {
  //   appIcon = "./build/512x512.png";
  // } else {
  //   appIcon = "./build/256x256.png";
  // }
  mainWindow = new BrowserWindow({
    width: 421,
    height,
    maxHeight: height,
    maxWidth: width,
    minHeight: height,
    minWidth: width,
    resizable: true,
    //icon: appIcon,
    // webPreferences: {
    //   nodeIntegration: true,
    //   devTools: false,
    //   webSecurity: true,
    // },
       webPreferences: {
     nodeIntegration: true,
     contextIsolation: false,
     sandbox: false,
     devTools: false,
     webSecurity: true,
   },
    backgroundColor: '#fff',
    autoHideMenuBar: true,
    frame: false,
    x: Math.floor(bounds.x + bounds.width / 2 - width / 2),
    y: Math.floor(bounds.y + bounds.height / 2 - height / 2)
  });
  ready = true;

  tray = createTrayIcon(getMainWindow);

  if (isDev) {
    mainWindow.loadURL(`http://localhost:4000`);
    if (openDevTools) {
      mainWindow.webContents.openDevTools({ mode: 'right' });
    }
  } else {
    mainWindow.loadFile('./dist/index.html');
    if (openDevTools) {
      mainWindow.webContents.openDevTools({ mode: 'right' });
    }
  }
  // if you hide the menu the shortcut CTLR-Q won't work
  // mainWindow.removeMenu();
  await initializeIpcNodeSide(getMainWindow);

  // Emitted when the window is about to be closed.
  // Note: We do most of our shutdown logic here because all windows are closed by
  //   Electron before the app quits.
  mainWindow.on('close', async (e: any) => {
    if (!mainWindow || shouldQuit()) {
      return;
    }
    // Prevent the shutdown
    e.preventDefault();
    mainWindow.hide();

    // toggle the visibility of the show/hide tray icon menu entries

    (tray as any)?.updateContextMenu();

    return;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('before-quit', () => {
  console.log('before-quit event');
  void closeRpcConnection();
  if (!process.env.DISABLE_AUTO_START_STOP) {
  console.log('belnet stop called');
    void doStopBelnetProcess();
  } else {
    logLineToAppSide(
      'ENV "DISABLE_AUTO_START_STOP" is set, not auto starting belnet daemon'
    );
  }

  if (tray) {
    tray.destroy();
  }
  // localStorage still holds the cached public IP, device location and exit
  // aliases: write it to disk now instead of whenever Chromium gets to it
  session.defaultSession.flushStorageData();
  markShouldQuit();
});

// Quit when all windows are closed.
app.on('window-all-closed', () => {
  // On OS X it is common for applications and their menu bar
  // to stay active until the user quits explicitly with Cmd + Q
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (!ready) {
    return;
  }

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (mainWindow) {
    mainWindow.show();
  } else {
    createWindow();
  }
});

// Defense in depth. We never intend to open webviews or windows. Prevent it completely.
app.on('web-contents-created', (createEvent, contents) => {
  contents.on('will-attach-webview', (attachEvent) => {
    attachEvent.preventDefault();
  });
  // contents.on('new-window', (newEvent) => {
  //   newEvent.preventDefault();
  // });
     contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

const checkForUpdatesSilently = () => {
  autoUpdater.checkForUpdates().catch((e) => {
    // a failed update check must never bother the user
    console.info('checkForUpdates failed:', e);
  });
};

const stopUpdateChecks = () => {
  if (updateInterval) {
    clearInterval(updateInterval);
    updateInterval = null;
  }
};

app.on('ready', () => {
  createWindow();
  // silent check on startup and then periodically; users are only
  // notified when an update actually exists.
  checkForUpdatesSilently();
  updateInterval = setInterval(checkForUpdatesSilently, UPDATE_CHECK_INTERVAL_MS);
});

autoUpdater.on('update-available', () => {
  if (updateDialogShown) {
    return;
  }
  updateDialogShown = true;
  stopUpdateChecks();
  void dialog.showMessageBox({
    type: 'info',
    buttons: ['Ok'],
    title: 'Update Available',
    message: 'A new Belnet GUI version is available.',
    detail: 'The update download has started in the background.'
  });
});

autoUpdater.on('update-downloaded', () => {
  stopUpdateChecks();
  // ask instead of force-restarting the app under the user
  void dialog
    .showMessageBox({
      type: 'info',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update Ready',
      message: 'The update has been downloaded.',
      detail: 'Restart Belnet GUI to apply it.'
    })
    .then(({ response }) => {
      if (response === 0) {
        autoUpdater.quitAndInstall();
      }
    });
});

// update-not-available: intentionally silent.
//app.allowRendererProcessReuse = true;
