import { Dispatch } from 'react';
import { appendToApplogs } from '../../../features/appLogsSlice';
import {
  markAddExitSucceeded,
  markExitIsTurningOff,
  markExitFailedToLoad,
  markExitIsTurningOn,
  markExitNodesFromDaemon,
  setActiveExitAlias
} from '../../../features/exitStatusSlice';
import { setGlobalError } from '../../../features/statusSlice';
import { rememberExitAlias } from '../../../features/exitAliases';
import { setTabSelected } from '../../../features/uiStatusSlice';
import { addExit, deleteExit, fetchIpInfo } from '../../../ipc/ipcRenderer';
import { AppDispatch, store } from '../../store';

/**
 * Whether traffic really leaves through the exit: the address the internet
 * sees is no longer the public one. Two tries (each takes up to ~10s when
 * nothing gets through). Returns the address seen, or undefined.
 */
const PROBE_ATTEMPTS = 2;
const probeTrafficThroughExit = async (): Promise<string | undefined> => {
  for (let attempt = 1; attempt <= PROBE_ATTEMPTS; attempt++) {
    try {
      const { ip } = await fetchIpInfo();
      const publicIp = store.getState().ipAddress.publicIp;
      if (!publicIp || ip !== publicIp) {
        return ip;
      }
    } catch (e) {
      // nothing got through this time
    }
  }
  return undefined;
};

// Each turn-on gets a number. Cancelling bumps it, so the daemon's answer to
// a turn-on the user gave up on is logged and otherwise ignored.
let turnOnAttempt = 0;
// the number current right after the last cancel
let cancelledAt = -1;

/**
 * The daemon finished a turn-on the user had cancelled. For a BNS name the
 * daemon only maps the exit once the name resolves, which can be after the
 * cancel's unmap: if nothing else was started since, unmap again.
 */
const honourCancel = async (dispatch: AppDispatch): Promise<void> => {
  if (turnOnAttempt !== cancelledAt) {
    return; // the user started something else since
  }
  if (!store.getState().exitStatus.exitNodeFromDaemon) {
    try {
      // the poll may not have caught up: ask the daemon itself next time
      await deleteExit();
    } catch (e) {
      // nothing mapped / no answer: nothing to undo
    }
    return;
  }
  await turnExitOff(dispatch);
};

const dispatchExitFailedToTurnOn = (dispatch: Dispatch<any>) => {
  dispatch(markExitFailedToLoad());
  // if we were are already in error for another issue, do not override that error value

  if (store.getState().status.globalError === undefined) {
    dispatch(setGlobalError('error-add-exit'));
    // dispatch(setTabSelected('logs'));
  }
};

const dispatchExitFailedToTurnOff = (dispatch: Dispatch<any>) => {
  dispatch(markExitFailedToLoad());
  // if we were in error based on the exit, just remove that error as we did turn off the exit
  if (store.getState().status.globalError === 'error-add-exit') {
    dispatch(setGlobalError(undefined));
  }
};

export const turnExitOff = async (dispatch: AppDispatch): Promise<void> => {
  dispatch(appendToApplogs('TurnExitOFF =>'));
  dispatch(markExitIsTurningOff());
  dispatch(setActiveExitAlias(undefined));
  // trigger the IPC+RPC call
  let deleteExitResult: string;
  try {
    deleteExitResult = await deleteExit();
  } catch (e: any) {
    // No answer in time. Settle on what the daemon reports (the status poll
    // keeps it up to date) instead of staying "connecting" for good.
    const { exitNodeFromDaemon, exitAuthCodeFromDaemon } =
      store.getState().exitStatus;
    dispatch(
      markExitNodesFromDaemon({ exitNodeFromDaemon, exitAuthCodeFromDaemon })
    );
    dispatch(
      appendToApplogs(`TurnExitOFF <= no reply in time (${e?.message || e})`)
    );
    return;
  }

  if (deleteExitResult) {
    try {
      const parsed = JSON.parse(deleteExitResult);
      if (parsed.error) {
        dispatchExitFailedToTurnOff(dispatch);
        dispatch(appendToApplogs(`TurnExitOFF <= ${parsed.error}`));

        return;
      }
      if (parsed.result !== 'OK') {
        dispatchExitFailedToTurnOff(dispatch);
        dispatch(appendToApplogs(`TurnExitOFF <= ${parsed}`));
      } else {
        // Do nothing. At this point we are waiting for the next getSummaryStatus call
        // to send us the exit node set from the daemon.
        dispatch(appendToApplogs(`TurnExitOFF OK? <= ${parsed.result}`));
      }
    } catch (e) {
      dispatchExitFailedToTurnOff(dispatch);
      dispatch(appendToApplogs(`TurnExitOFF: <= ${deleteExitResult}`));

      return;
    }
  }
};

export const turnExitOn = async (
  dispatch: AppDispatch,
  exitNode?: string,
  authCode?: string
): Promise<void> => {
  if (!exitNode) {
    dispatch(appendToApplogs(`TurnExitON => Please enter an Exit Node first`));

    dispatchExitFailedToTurnOn(dispatch);
    return;
  }
  const toAppendToLogs = `TurnExitON with '${exitNode}.`;// '${authCode ? `and auth code: ${authCode}` : ' and no auth code.'}'`;
  dispatch(appendToApplogs(toAppendToLogs));

  // The daemon needs working paths through the belnet network to reach any
  // exit. With none, the attempt will most likely fail: say why up front.
  const { numPathsBuilt, numRoutersKnown } = store.getState().status;
  if (!numPathsBuilt) {
    dispatch(
      appendToApplogs(
        `Warning: belnet has no working paths right now (0 built, ${
          numRoutersKnown || 0
        } routers known): the exit is unlikely to be reachable`
      )
    );
  }

  const myAttempt = ++turnOnAttempt;
  const cancelled = () => myAttempt !== turnOnAttempt;
  dispatch(markExitIsTurningOn());
  // trigger the IPC+RPC call
  let addExitResult: string | null;
  try {
    addExitResult = await addExit(exitNode, authCode);
  } catch (e: any) {
    if (cancelled()) {
      await honourCancel(dispatch);
      return;
    }
    // No reply in time. The daemon lists the exit as soon as it is
    // requested, while it is still trying to reach it, so "still listed" does
    // not mean it works (seen: no answer even after 120s, and nothing got
    // through). Check that traffic really goes through before calling it
    // connected; otherwise give up on it instead of showing a dead
    // connection as "connected".
    const daemonExit = store.getState().exitStatus.exitNodeFromDaemon;
    if (daemonExit) {
      dispatch(
        appendToApplogs(
          `TurnExitON <= no reply in time; the daemon still lists exit ${daemonExit}: checking whether traffic gets through`
        )
      );
      const seenIp = await probeTrafficThroughExit();
      if (cancelled()) {
        return; // the cancel already removed the exit
      }
      if (seenIp) {
        dispatch(markAddExitSucceeded());
        dispatch(
          appendToApplogs(`TurnExitON <= traffic goes through the exit (${seenIp})`)
        );
        return;
      }
      dispatch(
        appendToApplogs(
          `TurnExitON <= the daemon never confirmed exit ${daemonExit} and no traffic gets through: turning it off`
        )
      );
      try {
        await deleteExit();
      } catch (err) {
        // the status poll shows whatever the daemon still has
      }
      dispatchExitFailedToTurnOn(dispatch);
    } else {
      dispatchExitFailedToTurnOn(dispatch);
      dispatch(
        appendToApplogs(
          `TurnExitON <= no reply from the daemon in time (${e?.message || e})`
        )
      );
    }
    return;
  }

  if (cancelled()) {
    dispatch(
      appendToApplogs(
        `TurnExitON <= answer after it was cancelled: ${String(
          addExitResult
        ).slice(0, 200)}`
      )
    );
    if (String(addExitResult).includes('OK: connected to')) {
      await honourCancel(dispatch);
    }
    return;
  }

  if (!addExitResult) {
    // no answer at all: go by what the daemon reports
    if (store.getState().exitStatus.exitNodeFromDaemon) {
      dispatch(markAddExitSucceeded());
    } else {
      dispatchExitFailedToTurnOn(dispatch);
      dispatch(appendToApplogs('TurnExitON <= empty reply from the daemon'));
    }
    return;
  }

  if (addExitResult) {
    try {
      const parsed = JSON.parse(addExitResult);
      if (parsed.error) {
        dispatchExitFailedToTurnOn(dispatch);
        dispatch(appendToApplogs(`TurnExitON <= '${parsed.error}'`));

        return;
      }
      if (!parsed.result || !parsed.result.startsWith('OK: connected to')) {
        dispatchExitFailedToTurnOn(dispatch);
        dispatch(appendToApplogs(`TurnExitON <= ${JSON.stringify(parsed)}`));
      } else {
        dispatch(appendToApplogs(`TurnExitON <= ${parsed.result}`));
        // A BNS name is resolved by the daemon, so exitMap will hold an
        // address that does not match what the user typed. Remember the name
        // so the node list can still mark the row they picked as connected.
        const resolved = /OK: connected to\s+(\S+)/.exec(String(parsed.result));
        const address = resolved ? resolved[1] : undefined;
        // now the exit really works: the UI may show "connected"
        dispatch(markAddExitSucceeded({ exitNode: address }));
        if (address && address !== exitNode) {
          dispatch(setActiveExitAlias({ alias: exitNode, address }));
          rememberExitAlias(address, exitNode);
        } else {
          dispatch(setActiveExitAlias(undefined));
        }
      }
    } catch (e) {
      dispatchExitFailedToTurnOn(dispatch);
      dispatch(appendToApplogs(`TurnExitON <= ${addExitResult}`));

      return;
    }
  }
};

/**
 * Gives up on a turn-on that the daemon has not answered yet (it can take
 * over a minute for an exit that is slow or unreachable). Removes the exit
 * from the daemon; the daemon's eventual answer to the cancelled request is
 * ignored.
 */
export const cancelTurnExitOn = async (dispatch: AppDispatch): Promise<void> => {
  turnOnAttempt++;
  cancelledAt = turnOnAttempt;
  dispatch(appendToApplogs('TurnExitON cancelled by the user'));
  await turnExitOff(dispatch);
  // If the status poll never saw the exit, no poll will report a change to
  // settle the state: do it here.
  if (!store.getState().exitStatus.exitNodeFromDaemon) {
    dispatch(
      markExitNodesFromDaemon({
        exitNodeFromDaemon: undefined,
        exitAuthCodeFromDaemon: undefined
      })
    );
  }
};
