import React from 'react';
import { useSelector } from 'react-redux';
import { TrayAction, TrayConnectionState } from '../../../sharedIpc';
import { appendToApplogs } from '../../features/appLogsSlice';
import {
  selectExitStatus,
  selectIsAddExitPending
} from '../../features/exitStatusSlice';
import { selectBelnetRunning } from '../../features/statusSlice';
import { onTrayAction, sendTrayState } from '../../ipc/ipcRenderer';
import {
  cancelTurnExitOn,
  turnExitOff,
  turnExitOn
} from '../components/PowerButton/PowerButtonActions';
import { useAppDispatch } from '../hooks';
import { AppDispatch, store } from '../store';
import {
  ConnectingStatus,
  getGlobalConnectingStatus,
  useGlobalConnectingStatus
} from './connectingStatus';

/** The node a Connect click uses: the one the Main tab shows as selected. */
const exitNodeToConnect = (exit: {
  exitNodeFromUser?: string;
  autoSelection?: { node: string };
}): string | undefined => exit.exitNodeFromUser || exit.autoSelection?.node;

const toTrayConnection = (
  status: ConnectingStatus,
  daemonRunning: boolean,
  addExitPending: boolean
): TrayConnectionState => {
  switch (status) {
    case 'connected':
      return 'connected';
    case 'switching':
      return 'switching';
    case 'connecting':
      // exitLoading also covers turning off; only a turn-on can be cancelled
      return addExitPending ? 'connecting' : 'disconnecting';
    case 'error-start-stop':
      return 'unavailable';
    case 'error-add-exit':
    case 'default':
    default:
      return daemonRunning ? 'disconnected' : 'unavailable';
  }
};

/**
 * Runs a tray menu click against the state at the moment of the click (the
 * menu may be a moment out of date), with the same rules as the power button.
 */
const runTrayAction = (action: TrayAction, dispatch: AppDispatch): void => {
  const state = store.getState();
  const status = getGlobalConnectingStatus(state);
  const exit = state.exitStatus;

  if (action === 'disconnect') {
    if (status === 'connected') {
      dispatch(appendToApplogs('Tray: disconnect'));
      void turnExitOff(dispatch);
    }
    return;
  }

  if (action === 'cancel') {
    if (status === 'connecting' && exit.addExitPending) {
      dispatch(appendToApplogs('Tray: cancel connecting'));
      void cancelTurnExitOn(dispatch);
    }
    return;
  }

  // connect: from disconnected, or retrying after a failed connect
  if (
    (status === 'default' || status === 'error-add-exit') &&
    state.status.isRunning
  ) {
    const node = exitNodeToConnect(exit);
    dispatch(appendToApplogs(`Tray: connect to ${node || '(no exit node)'}`));
    void turnExitOn(dispatch, node, exit.exitAuthCodeFromUser);
  }
};

/**
 * Keeps the tray menu's Connect / Disconnect entry in step with the app, and
 * carries out what the user picks there. Mounted once at the app root.
 */
export const useTrayMenu = (): void => {
  const dispatch = useAppDispatch();
  const status = useGlobalConnectingStatus();
  const daemonRunning = useSelector(selectBelnetRunning);
  const addExitPending = useSelector(selectIsAddExitPending);
  const hasExitNode = Boolean(exitNodeToConnect(useSelector(selectExitStatus)));

  const connection = toTrayConnection(status, daemonRunning, addExitPending);

  React.useEffect(() => {
    sendTrayState({ connection, hasExitNode });
  }, [connection, hasExitNode]);

  React.useEffect(
    () => onTrayAction((action) => runTrayAction(action, dispatch)),
    [dispatch]
  );
};
