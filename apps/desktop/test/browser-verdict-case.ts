// Run by r033-browser-verdict-fresh.test.ts in the app's own runtime (Electron's Node, ELECTRON_RUN_AS_NODE=1). Owner 03.12.2026: "ich
// hatte es schon zwei mal heute … wenn ich nach mehr als 2 stunden den Explorer aufrufe erscheint das" — "beim ersten Aufruf kommt die
// Fehlermeldung, egal was man macht; beim zweiten Start des Programms geht es". After 2 hours the demo key ends and the app connects the
// broker again IN THE SAME PROCESS. 0.3.1 remembered the one server certificate Chromium validated for the host at the first connection and
// never asked again: when the company's TLS inspection hands out another certificate for the host by then (inspection proxies mint and
// rotate their certificates, a cluster of them has one per node), or the laptop changed network (home ↔ office), Node's own chain check
// refuses (the expired issuing CA of the company chain) and the remembered verdict does not fit — refused, whatever one does, until a
// restart forgets it. Here: a company PKI (root, issuing CA valid + an expired copy of it that the inspection sends), a broker websocket
// whose certificate can change, a CONNECT proxy; the browser (Chromium's verify proc + net.fetch probe) is a stub that validates what a
// browser would: a certificate of the company's root, never another one. Prints one JSON line per case.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createHash, X509Certificate } from 'node:crypto';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';

const dir = mkdtempSync(join(tmpdir(), 'ux-verdict-'));
const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
const BROKER = 'localhost';                       // direct (transparent inspection): a name every machine resolves
const PROXIED = 'broker.corp-test.invalid';       // through the system's proxy (no DNS: nothing goes out directly)
try {
  const ssl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
  const day = (d: number) => new Date(Date.now() + d * 86400000).toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
  // the company: root, issuing CA (valid) and the SAME issuing CA expired (one key, one subject) — what the inspection sends
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'root.key', '-out', 'root.crt', '-days', '3', '-subj', '/O=t/CN=Corp Test Root');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'inter.key', '-out', 'inter.csr', '-subj', '/O=t/CN=Corp Issuing CA');
  mkdirSync(join(dir, 'ca', 'new'), { recursive: true }); writeFileSync(join(dir, 'ca', 'index.txt'), ''); writeFileSync(join(dir, 'ca', 'serial'), '1000\n');
  writeFileSync(join(dir, 'ca.cnf'), '[ca]\ndefault_ca=c\n[c]\ndir=ca\ndatabase=ca/index.txt\nnew_certs_dir=ca/new\nserial=ca/serial\ndefault_md=sha256\npolicy=p\nunique_subject=no\ncopy_extensions=copy\n[p]\norganizationName=optional\ncommonName=supplied\n[inter]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n[leaf]\nextendedKeyUsage=serverAuth\nauthorityKeyIdentifier=keyid\n');
  const ca = (cert: string, key: string, csr: string, outFile: string, ext: string, from: number, to: number) =>
    ssl('ca', '-batch', '-config', 'ca.cnf', '-cert', cert, '-keyfile', key, '-in', csr, '-out', outFile, '-extensions', ext, '-notext', '-startdate', day(from), '-enddate', day(to));
  ca('root.crt', 'root.key', 'inter.csr', 'inter-old.crt', 'inter', -40, -10);
  ca('root.crt', 'root.key', 'inter.csr', 'inter-new.crt', 'inter', -1, 3);
  // server certificates: issued by the company's issuing CA (a, b: two the inspection hands out for the same hosts; exp: expired;
  // wrong: for another host), and one of another CA nobody trusts (x)
  const leaf = (name: string, san: string, from: number, to: number, cert = 'inter-new.crt', key = 'inter.key') => {
    ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${name}`, '-addext', `subjectAltName=${san}`);
    ca(cert, key, `${name}.csr`, `${name}.crt`, 'leaf', from, to);
  };
  const SAN = `DNS:${BROKER},DNS:${PROXIED}`;
  leaf('a', SAN, -1, 2); leaf('b', SAN, -1, 2); leaf('exp', SAN, -5, -1); leaf('wrong', 'DNS:other.invalid', -1, 2);
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'x.key', '-out', 'x.crt', '-days', '2', '-subj', '/CN=x', '-addext', `subjectAltName=${SAN}`);
  // the certificate the host showed in another network (at home, no inspection), which the browser validated there
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'home.key', '-out', 'home.crt', '-days', '2', '-subj', '/CN=home', '-addext', `subjectAltName=${SAN}`);
  const pem = (f: string) => readFileSync(join(dir, f), 'utf8');
  // what goes over the wire: the leaf and the EXPIRED copy of the issuing CA (the company chain of the owner's laptop)
  let current = 'a';

  const srv = https.createServer({ key: pem('a.key'), cert: pem('a.crt') + pem('inter-old.crt') }, (_q, r) => { r.writeHead(200); r.end('ok'); });
  srv.on('upgrade', (q, sock) => {
    const accept = createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    setTimeout(() => sock.destroy(), 200);
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  const port = (srv.address() as net.AddressInfo).port;
  const serve = (name: string) => { current = name; srv.setSecureContext({ key: pem(`${name}.key`), cert: name === 'x' ? pem('x.crt') : pem(`${name}.crt`) + pem('inter-old.crt') }); };
  const seen: string[] = [];
  const proxy = http.createServer((_q, r) => { r.writeHead(403); r.end(); });
  proxy.on('connect', (req, client, head) => {
    seen.push(String(req.url));
    const up = net.connect(port, '127.0.0.1', () => { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.write(head); up.pipe(client); client.pipe(up); });
    up.on('error', () => client.destroy()); client.on('error', () => up.destroy());
  });
  await new Promise<void>((ok) => proxy.listen(0, '127.0.0.1', ok));
  const proxyAt = `127.0.0.1:${(proxy.address() as net.AddressInfo).port}`;

  // Node trusts the company's root (the system store has it) — its own chain check still refuses: the inspection sends the expired copy
  // of the issuing CA, and the valid one is in the browser's view only (as on the laptop)
  const tls24 = tls as typeof tls & { getCACertificates(t?: string): string[]; setDefaultCACertificates(c: string[]): void };   // Node 24 (Electron 45)
  tls24.setDefaultCACertificates([...tls24.getCACertificates('default'), pem('root.crt')]);

  // the browser: the certificate Chromium validated per host (net::OK) with its chain; a probe makes it look at what the host shows NOW
  // and validate it as a browser does (the company's root over the valid issuing CA) — a certificate of another CA it refuses
  const views = new Map<string, { leaf: string; chain: string[] }>();
  const validate = (host: string, name: string) => {
    if (name === 'x' || name === 'exp' || name === 'wrong') return;   // Chromium: not valid / not for this host — nothing recorded
    const c = pem(`${name}.crt`);
    views.set(host, { leaf: new X509Certificate(c).fingerprint256, chain: [c, pem('inter-new.crt'), pem('root.crt')] });
  };
  let asked = 0;
  const ask = async (host: string) => { asked++; validate(host, current); };

  const m = await import('../src/main/net-route.ts') as Record<string, any>;
  // the main process's wiring as main.ts does it (0.3.2: wireMainNet; 0.3.1: route + verdict side by side)
  const resolve = async (u: string) => (new URL(u).hostname === PROXIED ? `PROXY ${proxyAt}; DIRECT` : 'DIRECT');
  let netRoute: (u: string) => Promise<void>;
  if (typeof m['wireMainNet'] === 'function') {
    netRoute = m['wireMainNet']({ resolve, view: (h: string) => views.get(h), ask });
  } else {
    const route = m['createNetRoute'](resolve);
    m['useBrowserVerdict']((h: string) => views.get(h)?.leaf);
    netRoute = route;
  }
  const ws = (url: string) => new Promise<{ open: boolean; why?: string }>((ok) => {
    const w = new WebSocket(url);
    const t = setTimeout(() => { ok({ open: false, why: 'timeout' }); try { w.close(); } catch { /* */ } }, 8000);
    w.onopen = () => { clearTimeout(t); w.close(); ok({ open: true }); };
    w.onerror = (e) => { clearTimeout(t); ok({ open: false, why: String((e as { message?: string }).message ?? 'error') }); };
  });
  const direct = `wss://${BROKER}:${port}/`;
  const run = async (label: string, url: string, want: boolean, also: () => boolean = () => true) => {
    await netRoute(url);
    const r = await ws(url);
    out({ case: label, ok: r.open === want && also(), open: r.open, ...(r.why ? { why: r.why } : {}), asked, proxySaw: [...seen] });
  };

  // the first connection: the browser validated certificate a
  validate(BROKER, 'a'); serve('a');
  await run('first', direct, true);
  // V1 — 2 hours later the inspection hands out certificate b for the same host (same company chain): the reconnect must open
  serve('b');
  await run('V1-rotated', direct, true);
  // V2 — the browser's remembered verdict is of another network (at home: another CA's certificate it validated there); now in the
  // office the inspection's certificate b — the app asks the browser again and opens
  views.set(BROKER, { leaf: new X509Certificate(pem('home.crt')).fingerprint256, chain: [pem('home.crt')] });
  serve('b');
  await run('V2-network-changed', direct, true);
  // N1–N3 — never more than the browser would take: another CA's certificate, an expired one, one for another host stay refused
  serve('x'); await run('N1-other-ca', direct, false);
  serve('exp'); await run('N2-expired', direct, false);
  serve('wrong'); await run('N3-other-host', direct, false);
  // V3 — the system names a proxy (Windows settings / PAC): the browser's verdict still decides, through the proxy
  validate(PROXIED, 'a'); serve('b'); seen.length = 0;
  await run('V3-proxy', `wss://${PROXIED}/`, true, () => seen.includes(`${PROXIED}:443`));
  srv.close(); proxy.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
