/* eslint-disable @typescript-eslint/no-explicit-any */
import { join } from 'path';

import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  MenuItemConstructorOptions,
  Tray
} from 'electron';
import {
  IPC_TRAY_ACTION,
  IPC_TRAY_STATE,
  TRAY_CONNECTION_STATES,
  TrayAction,
  TrayState
} from './sharedIpc';

let tray: Tray | null = null;
let trayContextMenu = null;
let getMainWindowForTray: () => BrowserWindow | null = () => null;

// Until the renderer reports in, the daemon state is unknown: Connect is shown
// but disabled.
let trayState: TrayState = { connection: 'unavailable', hasExitNode: false };

const TOOLTIP_BY_CONNECTION: Record<TrayState['connection'], string> = {
  unavailable: 'Belnet GUI',
  disconnected: 'Belnet GUI: disconnected',
  connecting: 'Belnet GUI: connecting…',
  disconnecting: 'Belnet GUI: disconnecting…',
  switching: 'Belnet GUI: switching exit node…',
  connected: 'Belnet GUI: connected'
};

const isValidTrayState = (value: any): value is TrayState =>
  Boolean(value) &&
  (TRAY_CONNECTION_STATES as ReadonlyArray<string>).includes(
    value.connection
  ) &&
  typeof value.hasExitNode === 'boolean';

const showMainWindow = (): void => {
  const mainWindow = getMainWindowForTray();
  if (!mainWindow) {
    return;
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  (tray as any)?.forceOnTop(mainWindow);
  (tray as any)?.updateContextMenu();
};

/** Hands a tray click to the renderer, which runs the power button logic. */
const sendTrayAction = (action: TrayAction): void => {
  const mainWindow = getMainWindowForTray();
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (action === 'connect' && !trayState.hasExitNode) {
    // nothing to connect to yet: let the user pick an exit node
    showMainWindow();
    return;
  }
  mainWindow.webContents.send(IPC_TRAY_ACTION, action);
};

/** The first menu entry, Proton VPN style: what a click would do now. */
const connectionMenuItem = (): MenuItemConstructorOptions => {
  switch (trayState.connection) {
    case 'connected':
      return {
        id: 'disconnect',
        label: 'Disconnect',
        click: () => sendTrayAction('disconnect')
      };
    case 'connecting':
      return {
        id: 'cancelConnect',
        label: 'Cancel connecting',
        click: () => sendTrayAction('cancel')
      };
    case 'disconnecting':
      return { id: 'disconnecting', label: 'Disconnecting…', enabled: false };
    case 'switching':
      return { id: 'switching', label: 'Switching node…', enabled: false };
    case 'disconnected':
      return {
        id: 'connect',
        label: 'Connect',
        click: () => sendTrayAction('connect')
      };
    case 'unavailable':
    default:
      return { id: 'connect', label: 'Connect', enabled: false };
  }
};

/**
 * Call once at startup. The renderer reports its connection state here and the
 * tray menu is rebuilt when it changes.
 */
export function initializeTrayIpc(): void {
  ipcMain.on(IPC_TRAY_STATE, (_event, state: unknown) => {
    if (!isValidTrayState(state)) {
      console.info('ignoring invalid tray state', state);
      return;
    }
    if (
      state.connection === trayState.connection &&
      state.hasExitNode === trayState.hasExitNode
    ) {
      return;
    }
    trayState = state;
    if (tray && !tray.isDestroyed()) {
      (tray as any).updateContextMenu();
    }
  });
}

export function createTrayIcon(
  getMainWindow: () => BrowserWindow | null
): Tray {
  getMainWindowForTray = getMainWindow;
  // keep the duplicated part to allow for search and find
  const iconFile =
    process.platform === 'darwin'
      ? '256x256.png'
      : '512x512.png';

  const icon = join(__dirname, '../', 'images', iconFile);
  tray = new Tray(icon);

  (tray as any).forceOnTop = (mainWindow: BrowserWindow) => {
    if (mainWindow) {
      // On some versions of GNOME the window may not be on top when restored.
      // This trick should fix it.
      // Thanks to: https://github.com/Enrico204/Whatsapp-Desktop/commit/6b0dc86b64e481b455f8fce9b4d797e86d000dc1
      mainWindow.setAlwaysOnTop(true);
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(false);
    }
  };

  (tray as any).closeApp = () => {
    const mainWindow = getMainWindow();
    if (!mainWindow) {
      return;
    }
    app.quit()
  };
  (tray as any).toggleWindowVisibility = () => {
    const mainWindow = getMainWindow();
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        mainWindow.show();

        (tray as any).forceOnTop(mainWindow);
      }
    }
    (tray as any).updateContextMenu();
  };

  (tray as any).showWindow = showMainWindow;

  (tray as any).updateContextMenu = () => {
    const mainWindow = getMainWindow();

    if (!mainWindow || !tray || tray.isDestroyed()) {
      return;
    }

    // NOTE: we want to have the show/hide entry available in the tray icon
    // context menu, since the 'click' event may not work on all platforms.
    // For details please refer to:
    // https://github.com/electron/electron/blob/master/docs/api/tray.md.
    // Layout follows Proton VPN: connection action, Show/Hide, Quit.
    trayContextMenu = Menu.buildFromTemplate([
      connectionMenuItem(),
      { type: 'separator' },
      {
        id: 'toggleWindowVisibility',
        label: mainWindow.isVisible() ? 'Hide' : 'Show',
        click: (tray as any).toggleWindowVisibility
      },
      { type: 'separator' },
      {
        id: 'quit',
        label: 'Quit',
        click: () => {
          app.quit()
          // mainWindow.destroy();
          // app.quit.bind(app);
        }
      }
    ]);

    tray.setContextMenu(trayContextMenu);
    tray.setToolTip(TOOLTIP_BY_CONNECTION[trayState.connection]);
  };

  tray.on('click', (tray as any).showWindow);

  tray.setToolTip('Belnet GUI');
  (tray as any).updateContextMenu();

  return tray;
}
