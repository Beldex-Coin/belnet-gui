import React from 'react';
import styled from 'styled-components';
import { LiveWorldMap } from './LiveWorldMap';
import { useLiveMapState } from './liveMapState';

// Behind everything, where the static map background used to be. Fixed, like
// the old `background-attachment: fixed`, and click-through.
const MapLayer = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  width: 421px;
  height: 330.5px;
  z-index: -1;
  pointer-events: none;
`;

export const LiveWorldMapLayer = (): JSX.Element => {
  const state = useLiveMapState();
  return (
    <MapLayer>
      <LiveWorldMap {...state} />
    </MapLayer>
  );
};
