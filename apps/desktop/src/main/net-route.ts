// How the main process reaches the network in a company setting. Node ignores the system proxy and the system certificate store,
// so we apply both, as a browser does.
import { X509Certificate } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import { Agent, buildConnector, setGlobalDispatcher } from 'undici';

// the app runs on Electron 45's Node 24.22, where these exist; the repo's @types/node is the test runtime's and does not name them yet
type Tls24 = typeof tls & { getCACertificates(type?: 'default' | 'system' | 'bundled' | 'extra'): string[]; setDefaultCACertificates(certs: string[]): void };
type Http24 = typeof http & { setGlobalProxyFromEnv(env?: Record<string, string>): void };
const tls24 = tls as Tls24;
const http24 = http as Http24;

/** Chromium's answer for a URL ("PROXY host:port; DIRECT", "HTTPS host:port", "SOCKS5 host:port", "DIRECT") → the proxy URL Node's own
 *  proxy support takes, or undefined for direct. Node does not speak SOCKS: such an entry is skipped, the next one of the list counts. A DIRECT entry ends the search */
export function proxyUrlOf(answer: string): string | undefined {
  for (const entry of answer.split(';')) {
    const [kind, at] = entry.trim().split(/\s+/);
    // DIRECT is Chromium's choice to go without a proxy: the entries after it are only fallbacks and must not win
    if (kind === 'DIRECT') return undefined;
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

// a PAC script or proxy auto-detection that hangs never settles; every connection waits for the route first, before its own timeout starts
const RESOLVE_TIMEOUT_MS = 3000;

/** before an outgoing connection: asks the system's route for that URL and sets it as Node's global proxy (fetch, http(s), WebSocket).
 *  Node has one global proxy: the last proxy the system named carries every host it does not send direct; the hosts it sends direct go
 *  into NO_PROXY and stay there until the system routes them through a proxy again. With no proxy anywhere nothing is set */
export type NetRoute = ((url: string) => Promise<void>) & { /** the proxy Node's global route gives this host now (undefined: direct) */ proxyFor(host: string): string | undefined };
export function createNetRoute(resolve: (url: string) => Promise<string>, apply: (env: Record<string, string>) => void = (e) => http24.setGlobalProxyFromEnv(e), timeoutMs = RESOLVE_TIMEOUT_MS): NetRoute {
  let proxy: string | undefined;
  const direct = new Set<string>();
  const route = async (url: string) => {
    let u: URL;
    try { u = new URL(url); } catch { return; }
    const scheme = WEB.get(u.protocol);
    if (scheme === undefined) return;
    let answer: string;
    let timer: NodeJS.Timeout | undefined;
    try {
      answer = await Promise.race([resolve(`${scheme}//${u.host}/`), new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Error('the proxy resolution timed out')), timeoutMs); })]);
    } catch { return; } finally { clearTimeout(timer); }
    const p = proxyUrlOf(answer);
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (p === undefined) direct.add(host); else { proxy = p; direct.delete(host); }
    if (proxy === undefined) return;
    apply({ HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: [...LOOPBACK, ...direct].join(',') });
  };
  // the same rule as NO_PROXY above: the loopback and the hosts the system sends direct go direct, every other host to the last proxy
  const proxyFor = (host: string): string | undefined => {
    const h = host.replace(/^\[|\]$/g, '');
    return proxy === undefined || LOOPBACK.includes(h) || direct.has(h) ? undefined : proxy;
  };
  return Object.assign(route, { proxyFor });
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

/** Node does not trust the company root that the browser trusts, so for each host we add the chain Chromium validated with net::OK.
 *  A chain Chromium refused is never added. Before a connection, the host is asked once over the browser's network stack (`probe`,
 *  Electron's net.fetch); the chain Chromium validated for it (`chainOf`, from the session's certificate verify proc) is added to
 *  Node's CA list (`trust`). */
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

/** a browser session of its own, as the fresh probe needs it (Electron's Session) */
export type ProbeSession = { closeAllConnections(): Promise<void>; fetch(url: string, init: RequestInit): Promise<unknown> };

/** One look of the browser at a host, always over a new connection. Chromium validates a certificate only when it opens a connection, and
 *  it reuses an open one — also for another host behind the same address and certificate: the key service, asked first by the
 *  activation, carried the look at the demo broker, whose certificate was then never validated, and Node refused the broker until the
 *  app was started again. So each host has a session of its own (`sessionFor`), and its connections are closed before the look. Looks
 *  at one host at the same time share one, so none closes the connection of another */
export function createFreshProbe(sessionFor: (host: string) => ProbeSession | Promise<ProbeSession>, timeoutMs = 10000): (url: string) => Promise<unknown> {
  const running = new Map<string, Promise<unknown>>();
  const look = async (url: string, host: string) => {
    const s = await sessionFor(host);
    await s.closeAllConnections();
    return s.fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) });
  };
  return (url: string) => {
    const { host } = new URL(url);
    const now = running.get(host);
    if (now !== undefined) return now;
    const p = look(url, host).finally(() => { running.delete(host); });
    running.set(host, p);
    return p;
  };
}

/** the SHA-256 fingerprint of a PEM certificate, in the form Node's peer certificate gives it (AA:BB:…) */
export const fingerprintOf = (pem: string): string => new X509Certificate(pem).fingerprint256;

/** what the browser validated for a host (Chromium's verify proc, net::OK): the server certificate's SHA-256 fingerprint and the chain it
 *  built (PEM, leaf first — the issuing CA second) */
export type BrowserView = { leaf?: string; chain?: readonly string[] };

const inTime = (c: X509Certificate, now: number): boolean => Date.parse(c.validFrom) <= now && now <= Date.parse(c.validTo);
const SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

/** Does the browser's view of a host vouch for this server certificate (DER)? It must be valid now and for this host, and either
 *  be the very certificate Chromium validated, or be signed by the issuing CA of the chain Chromium validated for this host (a TLS
 *  inspection hands out new certificates for a host over time — or one per node of its cluster — all from the same issuing CA). Nothing
 *  else: another CA's certificate, an expired one, one for another host */
export function browserVouches(host: string, der: Buffer, view: BrowserView | undefined, now = Date.now()): boolean {
  if (view === undefined) return false;
  try {
    const leaf = new X509Certificate(der);
    const h = host.replace(/^\[|\]$/g, '');
    const forHost = net.isIP(h) !== 0 ? leaf.checkIP(h) !== undefined : leaf.checkHost(h) !== undefined;
    if (!inTime(leaf, now) || !forHost) return false;
    if (view.leaf !== undefined && view.leaf === leaf.fingerprint256) return true;
    const issuerPem = view.chain?.[1];
    if (issuerPem === undefined) return false;
    const issuer = new X509Certificate(issuerPem);
    const eku = leaf.keyUsage as string[] | undefined;
    return issuer.ca && inTime(issuer, now) && leaf.checkIssued(issuer) && leaf.verify(issuer.publicKey) && (eku === undefined || eku.length === 0 || eku.includes(SERVER_AUTH));
  } catch {
    return false;
  }
}

/** A tunnel through an HTTP(S) proxy (CONNECT host:port): the socket on which the connection to the host is made */
export function tunnel(proxy: string, host: string, port: number, timeoutMs = 15000): Promise<net.Socket> {
  const p = new URL(proxy);
  const at = net.isIP(host) === 6 ? `[${host}]:${port}` : `${host}:${port}`;
  const auth = p.username !== '' ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64')}\r\n` : '';
  return new Promise((ok, fail) => {
    const pport = Number(p.port) || (p.protocol === 'https:' ? 443 : 80);
    const s: net.Socket = p.protocol === 'https:' ? tls.connect({ host: p.hostname, port: pport, servername: p.hostname }) : net.connect(pport, p.hostname);
    const failed = (e: Error) => { s.destroy(); fail(e); };
    s.setTimeout(timeoutMs, () => failed(Object.assign(new Error(`the proxy ${p.host} did not answer`), { code: 'UND_ERR_CONNECT_TIMEOUT' })));
    s.once('error', failed);
    s.once(p.protocol === 'https:' ? 'secureConnect' : 'connect', () => s.write(`CONNECT ${at} HTTP/1.1\r\nHost: ${at}\r\n${auth}\r\n`));
    let head = Buffer.alloc(0);
    const onData = (d: Buffer) => {
      head = Buffer.concat([head, d]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) { if (head.length > 16384) failed(new Error('the proxy\'s answer is too long')); return; }
      s.removeListener('data', onData); s.removeListener('error', failed); s.setTimeout(0);
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(head.subarray(0, end).toString('latin1'))?.[1];
      if (status !== '200') { failed(Object.assign(new Error(`the proxy ${p.host} answered ${status ?? 'something else'} to CONNECT ${at}`), { code: 'UND_ERR_PROXY' })); return; }
      const rest = head.subarray(end + 4);
      if (rest.length > 0) s.unshift(rest);
      ok(s);
    };
    s.on('data', onData);
  });
}

/** The company's TLS inspection hands out a chain with an expired certificate in it; Chromium builds another, valid path through the
 *  Windows store, Node's TLS cannot. For the main process's own connections the browser's verdict decides: a connection Node's chain
 *  check refuses is taken only when the browser vouches for its server certificate (browserVouches). When the view does not vouch,
 *  the browser is asked again (`ask`: Chromium looks at the host now) and its fresh view decides; and with a proxy the system names
 *  (`proxyFor`) the connection goes through it here — Node's own proxy dispatcher would check the chain alone. Anything else stays
 *  refused with Node's reason */
export function browserVerdictConnector(viewOf: (host: string) => BrowserView | undefined,
  opts: { ask?: (host: string, port: number) => Promise<unknown>; proxyFor?: (host: string) => string | undefined } = {}): buildConnector.connector {
  const base = buildConnector({ rejectUnauthorized: false });
  return (o, cb) => {
    const port = Number(o.port) || (o.protocol === 'https:' ? 443 : 80);
    const verdict = (err: Error | null, socket: net.Socket | tls.TLSSocket | null) => {
      if (err !== null || socket === null) { cb(err ?? new Error('no socket'), null); return; }
      const s = socket as tls.TLSSocket;
      if (s.encrypted !== true || s.authorized) { cb(null, s); return; }
      const host = o.hostname;
      const raw = s.getPeerCertificate()?.raw;
      const refuse = () => { const code = String(s.authorizationError ?? 'UNABLE_TO_VERIFY'); s.destroy(); cb(Object.assign(new Error(code), { code }), null); };
      if (raw === undefined) { refuse(); return; }
      if (browserVouches(host, raw, viewOf(host))) { cb(null, s); return; }
      if (opts.ask === undefined) { refuse(); return; }
      opts.ask(host, port).then(() => undefined, () => undefined).then(() => { if (!s.destroyed && browserVouches(host, raw, viewOf(host))) cb(null, s); else refuse(); });
    };
    const proxy = opts.proxyFor?.(o.hostname);
    if (proxy === undefined) { base(o, verdict); return; }
    tunnel(proxy, o.hostname, port).then((sock) => {
      if (o.protocol !== 'https:') { cb(null, sock); return; }
      base({ ...o, httpSocket: sock }, verdict);
    }, (e: Error) => cb(e, null));
  };
}

/** sets the main process's global dispatcher (fetch, WebSocket) to one that takes the browser's verdict (browserVerdictConnector) */
export function useBrowserVerdict(viewOf: (host: string) => BrowserView | undefined, opts: Parameters<typeof browserVerdictConnector>[1] = {}): void {
  setGlobalDispatcher(new Agent({ connect: browserVerdictConnector(viewOf, opts) }));
}

/** The main process's way out as main.ts wires it: the system's route per URL (Node's http(s) agents take it as before) and the
 *  global dispatcher of fetch and WebSocket that goes the same route and takes the browser's verdict. Node's setGlobalProxyFromEnv
 *  replaces the global dispatcher with its own proxy agent — ours is set again right after it. `before` runs after the route for each
 *  URL (main.ts: the browser's CA chain into Node's list) */
export function wireMainNet(o: { resolve: (url: string) => Promise<string>; view: (host: string) => BrowserView | undefined;
  ask?: (host: string, port: number) => Promise<unknown>; before?: (url: string) => Promise<unknown>; setProxyEnv?: (env: Record<string, string>) => void }): (url: string) => Promise<void> {
  let install = (): void => {};
  const setEnv = o.setProxyEnv ?? ((e: Record<string, string>) => http24.setGlobalProxyFromEnv(e));
  const route = createNetRoute(o.resolve, (env) => { setEnv(env); install(); });
  install = () => useBrowserVerdict(o.view, { ...(o.ask !== undefined ? { ask: o.ask } : {}), proxyFor: route.proxyFor });
  install();
  return async (url: string) => { await route(url); await o.before?.(url); };
}
