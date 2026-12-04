import { Stack } from '@chakra-ui/react';
import React from 'react';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { ConnectedStatus } from './ConnectedStatus';
import { GeneralInfos } from './GeneralInfos';
import { GuiTabs } from './GuiTabs';
import { PowerButton } from './PowerButton/PowerButton';
import { ChangeNodeButton } from './ChangeNodeButton';
import { ChangeNodeScreen } from './ChangeNodeScreen';
import { SettingsScreen } from './SettingsScreen';
import { AboutModal } from './AboutModal';
import { TitleBar } from './TitleBar';
import { UploadInfo } from './UploadInfo';
import { DownloadInfo } from './DownloadInfo';
import { LiveWorldMapLayer } from './LiveWorldMap';
import {
  selectChangeNodeScreenOpen,
  selectSettingsScreenOpen
} from '../../features/uiStatusSlice';
import BelnetLogo from '../../../images/Belnet.svg';

const Container = styled.div`
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  background: ${(props) => props.theme.backgroundOpacity};
`;

const ConnectionInfo = styled.div`
  display: flex;
  justify-content: space-around;
  flex-flow: row wrap;
  align-items: stretch;
`;

export const AppLayout = (): JSX.Element => {
  const changeNodeOpen = useSelector(selectChangeNodeScreenOpen);
  const settingsOpen = useSelector(selectSettingsScreenOpen);

  return (
    <Container>
      {/* live world map: device location / exit node location */}
      <LiveWorldMapLayer />
      <TitleBar />
      <Stack
        padding="0px 25px 0 25px"
        width="100%"
        height="0px"
        flexGrow={1}
        zIndex="1"
      >
        <div style={{ margin: 'auto' }}>
          <img width="235" height="40" src={BelnetLogo} alt="Belnet Logo" />
        </div>
        <GeneralInfos />
        <ConnectionInfo>
          <DownloadInfo />
          <PowerButton />
          <UploadInfo />
        </ConnectionInfo>
        <ChangeNodeButton />
        <ConnectedStatus />
        <GuiTabs />
      </Stack>
      {changeNodeOpen && <ChangeNodeScreen />}
      {settingsOpen && <SettingsScreen />}
      <AboutModal />
    </Container>
  );
};
