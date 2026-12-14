/* eslint-disable @typescript-eslint/no-explicit-any */
import net from 'net';
import dns from 'dns';
import https from 'https';
import { takeEventByJobId } from './ipcNode';
import * as belnetProcessManager from './belnetProcessManager';
import { getMainWindow, getTrayIcon } from './main';
import { IPC_CHANNEL_KEY } from './sharedIpc';

let isRendererReady = false;

const PROBE_TIMEOUT_MS = 2000;
const PROBE_CONCURRENCY = 5;
const PROBE_PORTS = [443, 80];
// reply must beat the renderer IPC timeout (10s) and the main-process job TTL
// sweep (15s), so cap the whole probe run and return partial results.
const PROBE_GLOBAL_DEADLINE_MS = 8000;

/**
 * Measures the TCP connect time (ms) to a single host.
 * Resolves to null when the host cannot be resolved or reached within the
 * timeout: exit nodes addressed inside the belnet network are not directly
 * reachable from the host machine, and must simply be reported as unmeasured.
 */
const probeOneHost = async (host: string): Promise<number | null> => {
  // fail fast for in-network / unresolvable names
  const resolved = await new Promise<boolean>((resolve) => {
    dns.lookup(host, (err) => resolve(!err));
  });
  if (!resolved) {
    return null;
  }

  for (const port of PROBE_PORTS) {
    const latency = await new Promise<number | null>((resolve) => {
      const started = Date.now();
      const socket = new net.Socket();
      const finish = (value: number | null) => {
        socket.removeAllListeners();
        socket.destroy();
        resolve(value);
      };
      socket.setTimeout(PROBE_TIMEOUT_MS);
      socket.once('connect', () => finish(Date.now() - started));
      socket.once('timeout', () => finish(null));
      socket.once('error', () => finish(null));
      socket.connect(port, host);
    });
    if (latency !== null) {
      return latency;
    }
  }
  return null;
};

/**
 * IPC: probes a list of exit node hostnames with limited concurrency and
 * replies with a JSON object mapping hostname -> latency ms (or null).
 */
export async function probeExitNodeLatencies(
  jobId: string,
  hostsJson: string
): Promise<void> {
  const results: Record<string, number | null> = {};
  try {
    const hosts: Array<string> = JSON.parse(hostsJson);
    const queue = [...hosts];

    const worker = async () => {
      while (queue.length > 0) {
        const host = queue.shift();
        if (!host) {
          return;
        }
        results[host] = await probeOneHost(host);
      }
    };
    await Promise.race([
      Promise.all(
        new Array(Math.min(PROBE_CONCURRENCY, hosts.length))
          .fill(null)
          .map(worker)
      ),
      new Promise((resolve) => setTimeout(resolve, PROBE_GLOBAL_DEADLINE_MS))
    ]);
  } catch (e) {
    console.info('probeExitNodeLatencies failed with', e);
  }
  const event = takeEventByJobId(jobId);
  event?.sender.send(
    `${IPC_CHANNEL_KEY}-done`,
    jobId,
    null,
    JSON.stringify(results)
  );
}

// --- public / VPN IP address lookup ---
//
// Done here in the main process (Node https) rather than with fetch() in the
// renderer: no CORS for the file:// origin, and a throwaway agent forces a
// fresh TCP connection per lookup. A pooled keep-alive connection opened before the
// tunnel came up would otherwise keep reporting the pre-VPN address.
//
// Through a belnet exit a TCP connect takes ~0.4-0.7s and a full HTTPS reply
// ~2s. Node 20+ "happy eyeballs" (autoSelectFamily) abandons each address
// after 250ms, so every attempt over the tunnel failed (AggregateError /
// "timed out"); it is turned off for these lookups. The free geo-IP services
// also rate-limit or block busy exit IPs (HTTP 429 / 403), so they are asked
// in parallel and an IP-only service is the last resort.

type IpLookup = {
  ip?: string;
  country?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
};

type IpProvider = {
  url: string;
  // returns the ip (and country, when the provider knows it) from the
  // provider's JSON, or undefined if it reported an error
  parse: (json: any) => IpLookup | undefined;
};

const asText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

const asCoordinate = (value: unknown, max: number): number | undefined => {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max
    ? n
    : undefined;
};

const IP_PROVIDERS: Array<IpProvider> = [
  {
    url: 'https://ipwho.is/',
    parse: (json) =>
      json && json.success !== false
        ? {
            ip: asText(json.ip),
            country: asText(json.country),
            countryCode: asText(json.country_code),
            latitude: asCoordinate(json.latitude, 90),
            longitude: asCoordinate(json.longitude, 180)
          }
        : undefined
  },
  {
    url: 'https://ipapi.co/json/',
    parse: (json) =>
      json && !json.error
        ? {
            ip: asText(json.ip),
            country: asText(json.country_name),
            countryCode: asText(json.country_code || json.country),
            latitude: asCoordinate(json.latitude, 90),
            longitude: asCoordinate(json.longitude, 180)
          }
        : undefined
  }
];

// last resort when every geo provider failed: the IP only, no country
const IP_ONLY_PROVIDER: IpProvider = {
  url: 'https://api.ipify.org/?format=json',
  parse: (json) => (json && asText(json.ip) ? { ip: asText(json.ip) } : undefined)
};

// geo providers in parallel, then the IP-only one:
// Through an exit a round trip is ~0.75s (measured), and one lookup needs about
// four of them (TCP, TLS, request): ~2.3s on a good path, past 6s on a slow
// one. 10s + 8s stays under the renderer's 20s fetchIpAddress timeout.
const GEO_LOOKUP_TIMEOUT_MS = 10000;
const IP_ONLY_LOOKUP_TIMEOUT_MS = 8000;
const IP_LOOKUP_MAX_BODY_BYTES = 64 * 1024;

const getJson = (url: string, timeoutMs: number): Promise<any> =>
  new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        // a throwaway agent per lookup: a fresh TCP connection every time, as
        // with `agent: false`, plus the connect options
        agent: new https.Agent({
          keepAlive: false,
          // IPv4 only, so the public and VPN addresses compare like for like
          family: 4,
          // no 250ms-per-address cut-off: belnet connects take longer
          autoSelectFamily: false
        }),
        timeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
          // ipapi.co rejects requests without a user agent
          'User-Agent': 'belnet-gui'
        }
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
          if (body.length > IP_LOOKUP_MAX_BODY_BYTES) {
            req.destroy(new Error('response too large'));
          }
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
        res.on('error', reject);
      }
    );
    // `timeout` above only fires after timeoutMs with no bytes at all: a slow
    // TLS handshake or a trickling reply over the exit could run on past the
    // renderer's 20s fetchIpAddress timeout. This caps the whole request.
    const deadline = setTimeout(
      () => req.destroy(new Error('timed out')),
      timeoutMs
    );
    req.on('close', () => clearTimeout(deadline));
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
  });

/** Readable failure text, including each inner error of an AggregateError. */
const describeLookupError = (e: any): string =>
  Array.isArray(e?.errors) && e.errors.length
    ? e.errors.map((inner: any) => inner?.message || inner?.code).join('; ')
    : e?.message || e?.code || String(e);

/** One provider: its parsed answer, or an error naming the provider. */
const lookupIp = async (
  provider: IpProvider,
  timeoutMs: number
): Promise<{ found: IpLookup; url: string }> => {
  let json: any;
  try {
    json = await getJson(provider.url, timeoutMs);
  } catch (e) {
    throw new Error(`${provider.url}: ${describeLookupError(e)}`);
  }
  const found = provider.parse(json);
  if (!found?.ip || !net.isIP(found.ip)) {
    throw new Error(`${provider.url}: returned no ip`);
  }
  return { found, url: provider.url };
};

/**
 * IPC: looks up the address this machine currently appears from on the
 * internet. Before connecting that is the public IP; once the exit is mapped
 * all traffic leaves through the exit node, so the same lookup returns the
 * VPN IP -- and the country it reports is the exit node's country, which is
 * how a custom exit node (one not in the published list) gets a location.
 * The geo providers are asked in parallel and the first good answer wins;
 * if all of them fail, an IP-only provider is tried (no country then).
 * The latitude / longitude of the public IP (looked up while disconnected) is
 * the device location used to pick the nearest exit node.
 * Replies with JSON `{ ip, country?, countryCode?, latitude?, longitude?,
 * provider }` or `{ error }`, the error listing every provider's failure.
 */
export async function fetchIpAddress(jobId: string): Promise<void> {
  let reply: Record<string, string | number>;
  let geoFailure = '';
  try {
    let answer: { found: IpLookup; url: string };
    try {
      answer = await Promise.any(
        IP_PROVIDERS.map((provider) =>
          lookupIp(provider, GEO_LOOKUP_TIMEOUT_MS)
        )
      );
    } catch (geoError) {
      geoFailure = describeLookupError(geoError);
      console.info('fetchIpAddress: geo providers failed:', geoFailure);
      answer = await lookupIp(IP_ONLY_PROVIDER, IP_ONLY_LOOKUP_TIMEOUT_MS);
    }
    const { found, url } = answer;
    reply = { ip: found.ip as string, provider: url };
    if (found.country) {
      reply.country = found.country;
    }
    if (found.countryCode) {
      reply.countryCode = found.countryCode;
    }
    if (found.latitude !== undefined && found.longitude !== undefined) {
      reply.latitude = found.latitude;
      reply.longitude = found.longitude;
    }
  } catch (e: any) {
    const failure = [geoFailure, describeLookupError(e)]
      .filter(Boolean)
      .join('; ');
    console.info('fetchIpAddress failed:', failure);
    reply = { error: failure || 'no provider answered' };
  }
  const event = takeEventByJobId(jobId);
  event?.sender.send(`${IPC_CHANNEL_KEY}-done`, jobId, null, JSON.stringify(reply));
}

export function markRendererReady(jobId: string): void {
  isRendererReady = true;

  void belnetProcessManager.doStartBelnetProcess(jobId);
}

export function minimizeToTray(jobId: string, type: string): void {
  const mainWindow = getMainWindow();
  const tray = getTrayIcon();
  if (mainWindow?.isVisible() && type === 'minimize') {
    mainWindow.minimize();
  } else if(type === 'close') {
    if (tray) {
      (tray as any).closeApp();
    }
  }

  // closeApp() quits, and before-quit destroys the tray: updating its menu
  // then threw "Tray is destroyed"
  if (tray && !tray.isDestroyed()) {
    (tray as any).updateContextMenu();
  }
  const event = takeEventByJobId(jobId);
  event?.sender.send(`${IPC_CHANNEL_KEY}-done`, jobId, null, '');
}

export const getRendererReady = (): boolean => isRendererReady;
