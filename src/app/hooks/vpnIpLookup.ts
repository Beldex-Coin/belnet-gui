/**
 * Looks up the VPN IP (the exit node's public address) after connecting.
 * Kept free of React and redux so it can be tested on its own: everything it
 * needs is passed in.
 *
 *  - quick phase: a few attempts right after connecting (a lookup can still
 *    leave through the old route and return the public IP for a moment)
 *  - background phase: if that did not produce an answer through the tunnel,
 *    keep trying while still connected to the same exit. Some exits carry
 *    little or no traffic for minutes after connecting (new TCP connections
 *    time out); the VPN IP, and for custom exit nodes the map marker, then
 *    appear once the exit works instead of never.
 */

export type IpLookupResult = {
  ip: string;
  country?: string;
  latitude?: number;
  longitude?: number;
};

export type VpnIpLookupDeps = {
  fetchIpInfo: () => Promise<IpLookupResult>;
  getPublicIp: () => string | undefined;
  /** false once the connection or the exit node changed: stop quietly */
  isCurrent: () => boolean;
  setVpnIp: (vpn: {
    ip: string;
    country?: string;
    location?: { latitude: number; longitude: number };
  }) => void;
  markVpnIpLoading: (loading: boolean) => void;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<unknown>;
  now?: () => number;
};

export const SETTLE_AFTER_CONNECT_MS = 2000;
export const VPN_IP_MAX_ATTEMPTS = 4;
export const RETRY_DELAY_MS = 3000;
export const BACKGROUND_RETRY_DELAYS_MS = [30000, 60000, 120000];
export const BACKGROUND_RETRY_EVERY_MS = 300000;

export const trackVpnIp = async (deps: VpnIpLookupDeps): Promise<void> => {
  const now = deps.now ?? Date.now;

  /**
   * One lookup. Stores the answer when it came through the tunnel (or when
   * `acceptPublic`, so the quick phase still shows something) and returns
   * whether it did come through the tunnel.
   */
  const lookUp = async (acceptPublic: boolean): Promise<boolean> => {
    const { ip, country, latitude, longitude } = await deps.fetchIpInfo();
    if (!deps.isCurrent()) {
      return false;
    }
    const throughTunnel = ip !== deps.getPublicIp();
    if (!throughTunnel && !acceptPublic) {
      return false;
    }
    // The country is the exit node's location only when the lookup really
    // went through the tunnel. If it still reports the public IP, the country
    // is the user's own: don't present it as the exit node's.
    deps.setVpnIp({
      ip,
      country: throughTunnel ? country : undefined,
      // where the exit node is (live world map), for custom exit nodes that
      // are not in the published list
      location:
        throughTunnel && latitude !== undefined && longitude !== undefined
          ? { latitude, longitude }
          : undefined
    });
    if (!throughTunnel) {
      deps.log(`VPN IP lookup still returns the public IP (${ip})`);
    }
    return throughTunnel;
  };

  deps.markVpnIpLoading(true);
  await deps.sleep(SETTLE_AFTER_CONNECT_MS);

  let lastError = '';
  let gotPublicOnly = false;
  for (let attempt = 1; attempt <= VPN_IP_MAX_ATTEMPTS; attempt++) {
    if (!deps.isCurrent()) {
      return;
    }
    const last = attempt === VPN_IP_MAX_ATTEMPTS;
    try {
      if (await lookUp(last)) {
        return;
      }
      // the last attempt stored the public IP: keep looking in the background
      gotPublicOnly = last;
    } catch (e: any) {
      lastError = e?.message || String(e);
    }
    if (!last) {
      await deps.sleep(RETRY_DELAY_MS);
    }
  }
  if (!deps.isCurrent()) {
    return;
  }
  if (!gotPublicOnly) {
    deps.markVpnIpLoading(false);
    deps.log(`VPN IP lookup failed: ${lastError} (retrying in the background)`);
  }

  const startedAt = now();
  for (let retry = 0; ; retry++) {
    await deps.sleep(
      BACKGROUND_RETRY_DELAYS_MS[retry] ?? BACKGROUND_RETRY_EVERY_MS
    );
    if (!deps.isCurrent()) {
      return;
    }
    try {
      const before = now();
      if (await lookUp(false)) {
        const minutes = Math.max(1, Math.round((before - startedAt) / 60000));
        deps.log(`VPN IP found after retrying for ${minutes} min`);
        return;
      }
    } catch (e) {
      // still failing: try again later, without filling the log
    }
  }
};
