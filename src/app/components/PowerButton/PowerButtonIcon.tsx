import React, { useState, useEffect } from 'react';
import styled, { useTheme } from 'styled-components';
import { useDispatch, useSelector } from 'react-redux';
import { selectedTheme } from '../../../features/uiStatusSlice';
import {
  selectAuthCodeFromUser,
  selectExitNodeFromUser,
  selectIsAddExitPending
} from '../../../features/exitStatusSlice';
import {
  cancelTurnExitOn,
  turnExitOn,
  turnExitOff
} from './PowerButtonActions';
import { useGlobalConnectingStatus } from '../../hooks/connectingStatus';
import PowerOnDarkSvg from './PowerOnDarkSvg';
import PowerOffDarkSvg from './PowerOffDarkSvg';
import PowerOnWhiteSvg from './PowerOnWhiteSvg';
import PowerOffWhiteSvg from './PowerOffWhiteSvg';

export const PowerButtonIcon = (): JSX.Element => {
  const theme = useTheme();
  const themeType = useSelector(selectedTheme);
  const connectingStatus = useGlobalConnectingStatus();
  // the tunnel stays up across a node switch, so the icon stays "on"
  const isPoweredOn = (status: string) =>
    status === 'connected' || status === 'switching';
  const [power_on, setPowerOn] = useState(isPoweredOn(connectingStatus));
  const dispatch = useDispatch();
  useEffect(() => {
    setPowerOn(isPoweredOn(connectingStatus))
  }, [connectingStatus])
  const authCodeFromUser = useSelector(selectAuthCodeFromUser);
  const exitNodeFromUser = useSelector(selectExitNodeFromUser);
  const addExitPending = useSelector(selectIsAddExitPending);
  const setPowerStatus = () => {
    if (connectingStatus === 'connecting') {
      // Waiting for the daemon to reach the exit (can take over a minute for
      // a slow one): a click gives up on it. Turning off is not cancellable.
      if (addExitPending) {
        void cancelTurnExitOn(dispatch);
      }
      return;
    }
    if (
      connectingStatus === 'switching' ||
      connectingStatus === 'error-start-stop'
    ) {
      // a node switch owns the exit mapping until it settles
      return;
    }
    if (connectingStatus === 'connected') {
      void turnExitOff(dispatch);
      return;
    }
    // disconnected, or retrying after 'error-add-exit'. Exactly one call:
    // the error case used to call turnExitOn and then fall through to a
    // second call, sending two addExit requests for one click.
    void turnExitOn(dispatch, exitNodeFromUser, authCodeFromUser);
  }
  return (
    <>
      {themeType === 'light' && <div style={{ margin: 'auto' }} onClick={() => setPowerStatus()}>
        {power_on ? <PowerOnWhiteSvg /> : <PowerOffWhiteSvg />}
      </div>}
      {themeType === 'dark' && <div style={{ margin: 'auto' }} onClick={() => setPowerStatus()}>
        {power_on ? <PowerOnDarkSvg /> : <PowerOffDarkSvg />}
      </div>}
    </>
  );
};

