/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Exit node marker for the live world map: pure functions, no app state.
 */
import { getNodeLocation } from '../nearestExitNode';
import { MapMarker } from './LiveWorldMap';

/** "7xwt7szf91y8…sg4whu71ny.bdx" -> "7xwt7s…71ny.bdx" */
export const shortNodeName = (name: string): string => {
  if (name.length <= 18) {
    return name;
  }
  const suffix = name.toLowerCase().endsWith('.bdx') ? '.bdx' : '';
  const core = suffix ? name.slice(0, -suffix.length) : name;
  return `${core.slice(0, 6)}…${core.slice(-4)}${suffix}`;
};

/**
 * Where the exit node is: its coordinates in the published exit node list
 * (matched by BNS name or address), else the location of the VPN IP (custom
 * exit nodes that are not in the list).
 */
export const resolveExitMarker = ({
  names,
  displayName,
  nodes,
  vpnLocation,
  vpnCountry
}: {
  names: Array<string | undefined>;
  displayName?: string;
  nodes: Array<any>;
  vpnLocation?: { latitude: number; longitude: number };
  vpnCountry?: string;
}): { marker?: MapMarker; fromList: boolean } => {
  if (!displayName) {
    return { fromList: false };
  }
  const wanted = names
    .filter((n): n is string => Boolean(n))
    .map((n) => n.trim().toLowerCase());
  const node = nodes.find(
    (n) => typeof n?.name === 'string' && wanted.includes(n.name.trim().toLowerCase())
  );
  const nodeLocation = node ? getNodeLocation(node) : undefined;
  const location = nodeLocation ?? vpnLocation;
  if (!location) {
    return { fromList: false };
  }
  const listCountry =
    (typeof node?.country === 'string' && node.country.trim()) || undefined;
  // label and highlight describe the same place as the marker: the list's
  // country with the list's coordinates, the VPN IP's with the VPN IP's
  const country = nodeLocation
    ? listCountry || vpnCountry
    : vpnCountry || listCountry;
  return {
    marker: {
      latitude: location.latitude,
      longitude: location.longitude,
      title: shortNodeName(displayName),
      place: country || undefined,
      country: country || undefined
    },
    fromList: Boolean(nodeLocation)
  };
};
