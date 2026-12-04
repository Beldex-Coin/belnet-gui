import React from 'react';
import { useSelector } from 'react-redux';
import { selectExitStatus } from '../../../features/exitStatusSlice';
import { selectIpAddress } from '../../../features/ipAddressSlice';
import { selectedTheme } from '../../../features/uiStatusSlice';
import { useGlobalConnectingStatus } from '../../hooks/connectingStatus';
import { flattenNodes, getCachedList } from '../exitNodeList';
import { resolveExitMarker } from './exitMarker';
import { LiveWorldMapProps, MapMarker, MapPhase } from './LiveWorldMap';

// how often to look for the exit node in the exit node list while its
// location is still unknown (the list is fetched by the exit panel)
const EXIT_LIST_RECHECK_MS = 3000;

/** Live world map props from the app state. */
export const useLiveMapState = (): LiveWorldMapProps => {
  const status = useGlobalConnectingStatus();
  const dark = useSelector(selectedTheme) === 'dark';
  const { deviceLocation, vpnLocation, vpnCountry } = useSelector(selectIpAddress);
  const {
    exitNodeFromDaemon,
    exitNodeFromUser,
    activeExitAlias,
    activeExitAliasAddress
  } = useSelector(selectExitStatus);

  const phase: MapPhase =
    status === 'connected'
      ? 'connected'
      : status === 'connecting' || status === 'switching'
      ? 'connecting'
      : 'disconnected';

  // the BNS name the user picked, only while it still maps to this exit
  const alias =
    activeExitAlias && activeExitAliasAddress === exitNodeFromDaemon
      ? activeExitAlias
      : undefined;
  const displayName = alias || exitNodeFromDaemon || exitNodeFromUser;

  const [listCheck, setListCheck] = React.useState(0);

  const resolved = React.useMemo(
    () =>
      phase === 'connected'
        ? resolveExitMarker({
            names: [alias, exitNodeFromDaemon, exitNodeFromUser],
            displayName,
            nodes: flattenNodes(getCachedList() || []),
            vpnLocation,
            vpnCountry
          })
        : { fromList: false },
    // listCheck: re-read the module-level exit node cache
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      phase,
      alias,
      exitNodeFromDaemon,
      exitNodeFromUser,
      displayName,
      vpnLocation?.latitude,
      vpnLocation?.longitude,
      vpnCountry,
      listCheck
    ]
  );

  // the exit node list may still be loading when the tunnel comes up
  React.useEffect(() => {
    if (phase !== 'connected' || resolved.fromList) {
      return undefined;
    }
    const timer = setInterval(
      () => setListCheck((n) => n + 1),
      EXIT_LIST_RECHECK_MS
    );
    return () => clearInterval(timer);
  }, [phase, resolved.fromList]);

  const origin: MapMarker | undefined = deviceLocation
    ? {
        latitude: deviceLocation.latitude,
        longitude: deviceLocation.longitude,
        title: 'You'
      }
    : undefined;

  return { phase, origin, exit: resolved.marker, dark };
};
