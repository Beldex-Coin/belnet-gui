/**
 * Direction: Renderer -> Main -> Renderer
 * When renderer side wants to run some main functions, he call this IPC.
 * this can run either an rpc call (get status, add/remove exit,..) or a belnet process manager command (start/stop the service)
 */

export const IPC_CHANNEL_KEY = 'ipc-channel';

/**
 * Direction: Main -> Renderer
 * When main side wants to add a log line in the renderer log screen it calls this IPC
 */
export const IPC_LOG_LINE = 'log-line-to-app';

/**
 * Direction: Main -> Renderer
 * When main side wants to set the global error status on the renderer side he calls this method
 */
export const IPC_GLOBAL_ERROR = 'ipc-global-error';
export type StatusErrorTypeSet = 'error-start-stop' | 'error-add-exit';

export type StatusErrorType = StatusErrorTypeSet | undefined;

/**
 * Direction: Renderer -> Main
 * User settings (theme, auto-connect) are kept by the main process in
 * electron-store (settings.json in the userData folder), not in the
 * renderer's localStorage: Chromium writes localStorage to disk lazily, and on
 * Windows the values were lost across restarts.
 * GET is synchronous (ipcRenderer.sendSync) so the redux store starts with
 * the saved values; SET is fire-and-forget.
 */
export const IPC_SETTINGS_GET = 'settings-get';
export const IPC_SETTINGS_SET = 'settings-set';

export type PersistedSettings = {
  theme?: 'light' | 'dark';
  autoConnect?: boolean;
};

export const DEBUG_IPC_CALLS = true;
export const DEBUG_IPC_CALLS_GET_STATUS = false;
