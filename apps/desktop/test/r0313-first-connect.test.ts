// The first start after an installation connects to the demo, with and without an e-mail. What kept it from connecting:
//   the browser's look at the broker went over the connection the activation had opened to the key service (same address, same
//   certificate), so Chromium never validated the broker's certificate and Node refused it until the next start;
//   the second button of the activation window only closed it, and Connect went to the broker without a key.
//   F1 each look is a new connection: the host's own session, its connections closed first — also the second time
//   F2 looks at one host at the same time share one; another host has its own session
//   F3 main.ts looks at a host only this way, and the verify proc is set on that session
//   F4 Connect to the demo without a key gets one first, without an e-mail; a typed key is used as it is
//   F5 when no key is given, Connect says why and does not ask the broker
//   F6 both buttons of the activation window activate
// The whole way in the real app: smoke/first-start.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';
import { createFreshProbe } from '../src/main/net-route.ts';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-sess-'));
const servers: Server[] = [];
after(async () => { for (const s of servers) await new Promise((r) => s.close(r)); rmSync(dir, { recursive: true, force: true }); });
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Req = { code: string; install: string; email?: string };
const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const keychain = () => ({ available: async () => true, encrypt: async (s: string) => Buffer.from('k:' + s).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) });

/** the issuer: each call a new key that ends after `lifeS` seconds */
async function issuer(lifeS: number): Promise<{ url: string; got: Req[]; keys: string[] }> {
  const got: Req[] = [], keys: string[] = [];
  const s = createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      got.push(JSON.parse(b) as Req);
      const exp = Math.floor(Date.now() / 1000) + lifeS;
      const key = jwt({ name: 'se-x', exp, n: keys.length, nats: { tags: ['edition:special'] } });
      keys.push(key);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ key, until: new Date(exp * 1000).toISOString(), demoUntil: '2026-12-31' }));
    });
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1/activate`, got, keys };
}
function profile(url: string): { settingsFile: string; defaultsFile: string } {
  const d = mkdtempSync(join(dir, 'p-'));
  const defaultsFile = join(d, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ activation: { code: 'ACT', endpoints: [url] } }));
  return { settingsFile: join(d, 'settings.json'), defaultsFile };
}
function recorder(): { seen: ConnectOptions[]; closed: number; connectorFor: () => Connector } {
  const r = { seen: [] as ConnectOptions[], closed: 0, connectorFor: (): Connector => ({ kind: 'nats', async connect(o: ConnectOptions) { r.seen.push(o); }, async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [], link: { state: 'open' } }), async close() { r.closed++; } }) as Connector };
  return r;
}


const DEMO = { kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' };

test('F1 F2 each look at a host is a new connection in the host\'s own session', async () => {
  const log: string[] = [];
  const probe = createFreshProbe((host) => ({
    async closeAllConnections() { log.push(`close ${host}`); },
    async fetch(url: string) { log.push(`look ${url}`); return {}; },
  }));
  await Promise.all([probe('https://keys.example/a'), probe('https://broker.example/'), probe('https://broker.example/')]);
  assert.deepEqual([...log].sort(), ['close broker.example', 'close keys.example', 'look https://broker.example/', 'look https://keys.example/a']);
  log.length = 0;
  await probe('https://broker.example/');
  assert.deepEqual(log, ['close broker.example', 'look https://broker.example/'], 'the second look closes the first connection');
});

test('F1 a look that fails does not block the next one', async () => {
  let n = 0;
  const probe = createFreshProbe(() => ({ async closeAllConnections() {}, async fetch() { if (++n === 1) throw new Error('offline'); return 'seen'; } }));
  await assert.rejects(probe('https://broker.example/'), /offline/);
  assert.equal(await probe('https://broker.example/'), 'seen');
});

test('F3 the app looks at a host in a session of its own whose verdicts are recorded', () => {
  const main = readFileSync(join(app, 'src', 'main', 'main.ts'), 'utf8');
  assert.match(main, /const probe = createFreshProbe\(async \(host\) => \{[^\n]*fromPartition\(`trust:\$\{host\}`\)[^\n]*recordVerdicts\(s\)/);
  assert.doesNotMatch(main, /net\.fetch\([^\n]*HEAD/);
});

test('F4 Connect without a key gets one first', async () => {
  const i = await issuer(7200), r = recorder();
  const h = createHandlers({ ...profile(i.url), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['connect']!(DEMO)).ok, true);
  assert.equal(i.got.length, 1);
  assert.ok(!('email' in i.got[0]!), 'no e-mail');
  assert.equal(r.seen.at(-1)!.accessKey, i.keys[0]);
  await h['connect']!(DEMO);
  assert.equal(i.got.length, 1, 'a key that is still valid is used again');
  await h['disconnect']!();
});

test('F4 a typed key is used as it is', async () => {
  const i = await issuer(7200), r = recorder(), typed = jwt({ name: 'mine', exp: Math.floor(Date.now() / 1000) + 3600 });
  const h = createHandlers({ ...profile(i.url), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, accessKey: typed })).ok, true);
  assert.equal(i.got.length, 0);
  assert.equal(r.seen.at(-1)!.accessKey, typed);
  await h['disconnect']!();
});

test('F5 no key given: Connect says why, the broker is not asked', async () => {
  const s = createServer((_q, res) => { res.writeHead(410, { 'content-type': 'application/json' }); res.end('{}'); });
  servers.push(s);
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', () => ok()));
  const r = recorder();
  const h = createHandlers({ ...profile(`http://127.0.0.1:${(s.address() as { port: number }).port}/v1/activate`), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  const a = await h['connect']!(DEMO);
  assert.equal(a.ok, false);
  assert.match(a.message, /The demo has ended/);
  assert.equal(r.seen.length, 0);
});

test('F6 both buttons activate', () => {
  const page = readFileSync(join(app, 'src', 'renderer', 'index.html'), 'utf8'), code = readFileSync(join(app, 'src', 'renderer', 'renderer.ts'), 'utf8');
  assert.match(page, /id="act-later"[^>]*>Without e-mail</);
  assert.match(code, /\$\('act-later'\)\.onclick = \(\) => void go\(\{\}\);/);
});
