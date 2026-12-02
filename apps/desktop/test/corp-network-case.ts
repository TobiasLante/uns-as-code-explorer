// Run by r031-corp-network.test.ts in the app's own runtime (Electron's Node, ELECTRON_RUN_AS_NODE=1): a company network as the downloads
// meet it (owner 02.12.2026: "kann es sein, dass der port in firmennetzwerken gesperrt ist?" — 265 activations since 19.11., not one from
// outside our network). Nothing goes out directly (the hosts are *.invalid: no DNS, as behind a firewall); only a proxy reaches out, and it
// opens every TLS connection itself with the company's own root certificate (TLS inspection, as Zscaler or a Palo Alto do). The system
// knows the proxy (Windows settings / PAC — here a stub of Electron's session.resolveProxy) and holds the company's root (here handed in as
// the "system" store). Prints one JSON line per case.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';

const dir = mkdtempSync(join(tmpdir(), 'ux-corp-'));
const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o));
const KEYS = 'keys.corp-test.invalid', BROKER = 'broker.corp-test.invalid', INTERNAL = 'internal.corp-test.invalid';
try {
  // the company's root and the certificate its proxy shows for every host it opens
  const ssl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Corp Inspection Root');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'srv.key', '-out', 'srv.csr', '-subj', '/CN=inspected');
  writeFileSync(join(dir, 'san.ext'), `subjectAltName=DNS:${KEYS},DNS:${BROKER},DNS:api.github.com\n`);
  ssl('x509', '-req', '-in', 'srv.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'srv.crt', '-days', '2', '-extfile', 'san.ext');
  const caPem = readFileSync(join(dir, 'ca.crt'), 'utf8');

  // behind the proxy: the key service, GitHub's release API and a broker's websocket — all answered by one inspected server
  const seen: string[] = [];
  const stub = https.createServer({ key: readFileSync(join(dir, 'srv.key')), cert: readFileSync(join(dir, 'srv.crt')) }, (req, res) => {
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      if (req.url === '/v1/activate') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ key: 'eyJh.eyJi.sig', until: '2099-01-01T00:00:00Z' })); return; }
      res.writeHead(404); res.end('{}');
    });
  });
  stub.on('upgrade', (req, sock) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    setTimeout(() => sock.destroy(), 200);
  });
  await new Promise<void>((ok) => stub.listen(0, '127.0.0.1', ok));
  const stubPort = (stub.address() as net.AddressInfo).port;
  const proxy = http.createServer((_req, res) => { res.writeHead(403); res.end(); });
  proxy.on('connect', (req, client, head) => {
    seen.push(String(req.url));
    const up = net.connect(stubPort, '127.0.0.1', () => { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.write(head); up.pipe(client); client.pipe(up); });
    up.on('error', () => client.destroy()); client.on('error', () => up.destroy());
  });
  await new Promise<void>((ok) => proxy.listen(0, '127.0.0.1', ok));
  const proxyAt = `127.0.0.1:${(proxy.address() as net.AddressInfo).port}`;
  // Electron's session.resolveProxy as a company's PAC answers: the internal host direct, everything else through the proxy
  const resolve = async (u: string) => (new URL(u).hostname === INTERNAL ? 'DIRECT' : `PROXY ${proxyAt}; DIRECT`);

  // A — the app's own outgoing calls with the system's route: activation, update check, the demo broker's websocket
  const { createHandlers } = await import('../src/main/handlers.ts');
  let netRoute: ((u: string) => Promise<void>) | undefined;
  let trust: ((src: () => string[]) => number) | undefined;
  try {
    const m = await import('../src/main/net-route.ts');
    netRoute = m.createNetRoute(resolve);
    trust = (src) => m.trustSystemCertificates(src);
  } catch (e) { out({ case: 'module', ok: false, why: `src/main/net-route.ts: ${(e as Error).message.split('\n')[0]}` }); }
  const added = trust?.(() => [caPem]) ?? 0;
  out({ case: 'trust', ok: added >= 1, added });
  const defaultsFile = join(dir, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ activation: { code: 'ACT-CORP', endpoints: [`https://${KEYS}/v1/activate`] } }));
  const h = createHandlers({ settingsFile: join(dir, 'settings.json'), defaultsFile, appVersion: '0.3.0', ...(netRoute ? { netRoute } : {}) } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;
  const act = await h['activate']!({});
  out({ case: 'activate', ok: act.ok === true && seen.includes(`${KEYS}:443`), result: act, proxySaw: [...seen] });
  seen.length = 0;
  await h['update']!();
  out({ case: 'update', ok: seen.includes('api.github.com:443'), proxySaw: [...seen] });
  seen.length = 0;
  const c = await Promise.race([h['connect']!({ kind: 'nats', url: `wss://${BROKER}` }), new Promise((ok) => setTimeout(() => ok({ timeout: true }), 15000))]);
  await h['disconnect']?.();
  out({ case: 'broker', ok: seen.includes(`${BROKER}:443`), proxySaw: [...seen], connect: JSON.stringify(c).slice(0, 200) });
  // B — a host the system sends direct stays direct (a broker in the plant's own network must never go to the company's proxy)
  seen.length = 0;
  if (netRoute) await netRoute(`wss://${INTERNAL}`);
  await new Promise<void>((ok) => { const ws = new WebSocket(`wss://${INTERNAL}`); const done = () => { ws.close(); ok(); }; ws.onopen = done; ws.onerror = done; setTimeout(done, 8000); });
  out({ case: 'direct', ok: netRoute !== undefined && !seen.includes(`${INTERNAL}:443`), proxySaw: [...seen] });
  stub.close(); proxy.close();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(0);
