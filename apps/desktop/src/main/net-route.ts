// The main process's way out in a company network (owner 02.12.2026: "kann es sein, dass der port in firmennetzwerken gesperrt ist?" —
// "jetzt", "bugfix"). The port is 443 everywhere; a company network adds a proxy (nothing goes out directly) and TLS inspection (its own
// root certificate in the system store). Node's fetch, http(s) and WebSocket in the main process take neither on their own — the
// activation, the update check and the demo broker's websocket failed before they reached us, so nobody saw it. A browser takes both
// from the system; the main process now does the same: the system's certificate store is trusted next to Node's own list, and before
// each outgoing connection the route the system gives that URL (Electron's session.resolveProxy: Windows settings, PAC, bypass list) is set
// as Node's global proxy.
import { X509Certificate } from 'node:crypto';
import http from 'node:http';
import tls from 'node:tls';
import { Agent, buildConnector, setGlobalDispatcher } from 'undici';

// the app runs on Electron 45's Node 24.22, where these exist; the repo's @types/node is the test runtime's and does not name them yet
type Tls24 = typeof tls & { getCACertificates(type?: 'default' | 'system' | 'bundled' | 'extra'): string[]; setDefaultCACertificates(certs: string[]): void };
type Http24 = typeof http & { setGlobalProxyFromEnv(env?: Record<string, string>): void };
const tls24 = tls as Tls24;
const http24 = http as Http24;

/** Chromium's answer for a URL ("PROXY host:port; DIRECT", "HTTPS host:port", "SOCKS5 host:port", "DIRECT") → the proxy URL Node's own
 *  proxy support takes, or undefined for direct. Node does not speak SOCKS: such an entry is skipped, the next one of the list counts */
export function proxyUrlOf(answer: string): string | undefined {
  for (const entry of answer.split(';')) {
    const [kind, at] = entry.trim().split(/\s+/);
    if (at === undefined) continue;
    if (kind === 'PROXY') return `http://${at}`;
    if (kind === 'HTTPS') return `https://${at}`;
  }
  return undefined;
}

// the loopback never goes to a proxy (the MCP server, the tests' brokers on this computer)
const LOOPBACK = ['localhost', '127.0.0.1', '::1'];
// a raw TCP broker (nats://, mqtt://, kafka) cannot go through a web proxy — only http(s) and ws(s) are routed
const WEB = new Map([['https:', 'https:'], ['http:', 'http:'], ['wss:', 'https:'], ['ws:', 'http:']]);

/** before an outgoing connection: asks the system's route for that URL and sets it as Node's global proxy (fetch, http(s), WebSocket).
 *  Node has one global proxy: the last proxy the system named carries every host it does not send direct; the hosts it sends direct go
 *  into NO_PROXY and stay there until the system routes them through a proxy again. With no proxy anywhere nothing is set */
export function createNetRoute(resolve: (url: string) => Promise<string>, apply: (env: Record<string, string>) => void = (e) => http24.setGlobalProxyFromEnv(e)): (url: string) => Promise<void> {
  let proxy: string | undefined;
  const direct = new Set<string>();
  return async (url: string) => {
    let u: URL;
    try { u = new URL(url); } catch { return; }
    const scheme = WEB.get(u.protocol);
    if (scheme === undefined) return;
    let answer: string;
    try { answer = await resolve(`${scheme}//${u.host}/`); } catch { return; }
    const p = proxyUrlOf(answer);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (p === undefined) direct.add(host); else { proxy = p; direct.delete(host); }
    if (proxy === undefined) return;
    apply({ HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: [...LOOPBACK, ...direct].join(',') });
  };
}

/** trusts the system's certificate store (Windows store, macOS keychain, the Linux bundle) next to Node's own list, as a browser does — a
 *  company's TLS inspection puts its root there. Returns how many certificates the system added; a system store that cannot be read
 *  leaves Node's list as it was */
export function trustSystemCertificates(system: () => string[] = () => tls24.getCACertificates('system')): number {
  try {
    const own = tls24.getCACertificates('default');
    const known = new Set(own);
    const added = system().filter((c) => !known.has(c));
    if (added.length > 0) tls24.setDefaultCACertificates([...own, ...added]);
    return added.length;
  } catch {
    return 0;
  }
}

/** the CA certificates of a chain the browser validated (leaf first, as Electron's verify proc gives it) — all but the leaf */
export function caOfChain(chain: readonly string[]): string[] {
  return chain.slice(1).filter((p) => p.includes('BEGIN CERTIFICATE'));
}

/** 0.3.1 update (owner's laptop: the activation over net.fetch went through, the demo broker's websocket over Node did not — "connection
 *  closed"): Node trusts for a host what the browser trusted for it. Before a connection, the host is asked once over the browser's
 *  network stack (`probe`, Electron's net.fetch); the chain Chromium validated with net::OK for it (`chainOf`, from the session's
 *  certificate verify proc) is added to Node's CA list (`trust`). Only what Chromium itself accepted is added, never a chain it refused */
export function createBrowserTrust(probe: (url: string) => Promise<unknown>, chainOf: (host: string) => readonly string[] | undefined,
  trust: (pems: string[]) => number = (pems) => trustSystemCertificates(() => pems)): (url: string) => Promise<number> {
  const done = new Set<string>();
  return async (url: string) => {
    let u: URL;
    try { u = new URL(url); } catch { return 0; }
    if (!['https:', 'wss:'].includes(u.protocol) || done.has(u.host)) return 0;
    try { await probe(`https://${u.host}/`); } catch { /* the chain is known once the handshake ran, whatever the answer */ }
    const chain = chainOf(u.hostname);
    if (chain === undefined) return 0;
    done.add(u.host);
    return trust(caOfChain(chain));
  };
}

/** the SHA-256 fingerprint of a PEM certificate, in the form Node's peer certificate gives it (AA:BB:…) */
export const fingerprintOf = (pem: string): string => new X509Certificate(pem).fingerprint256;

/** 0.3.1 update 3 (owner's laptop: "connection closed (CERT_HAS_EXPIRED: certificate has expired)" for wss://nats-demo… while the
 *  browser on the same computer accepts the connection): the company's TLS inspection hands out a chain with an expired certificate in
 *  it; Chromium builds another, valid path through the Windows store, Node's TLS cannot. For the main process's own connections the
 *  browser's verdict decides: a connection Node's chain check refuses is taken only when its server certificate is exactly the one
 *  Chromium validated with net::OK for that host (`leafOf`: host → SHA-256 fingerprint). Anything else stays refused with Node's reason */
export function browserVerdictConnector(leafOf: (host: string) => string | undefined): buildConnector.connector {
  const base = buildConnector({ rejectUnauthorized: false });
  return (opts, cb) => base(opts, (err, socket) => {
    if (err !== null || socket === null) { cb(err ?? new Error('no socket'), null); return; }
    const s = socket as tls.TLSSocket;
    if (s.encrypted !== true || s.authorized) { cb(null, s); return; }
    const fp = s.getPeerCertificate()?.fingerprint256;
    if (fp !== undefined && fp === leafOf(opts.hostname)) { cb(null, s); return; }
    const code = String(s.authorizationError ?? 'UNABLE_TO_VERIFY');
    s.destroy();
    cb(Object.assign(new Error(code), { code }), null);
  });
}

/** sets the main process's global dispatcher (fetch, WebSocket) to one that takes the browser's verdict (browserVerdictConnector) */
export function useBrowserVerdict(leafOf: (host: string) => string | undefined): void {
  setGlobalDispatcher(new Agent({ connect: browserVerdictConnector(leafOf) }));
}
