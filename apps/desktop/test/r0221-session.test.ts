// Desktop oracle 0.2.21 "2-hour demo sessions" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~18:55Z (to opt-81, verbatim, relayed): "2 stunden laufzeit aber trotzdem endet das alles am 31.12. dann gibt es nur
// noch 2 stunden schlüssel gegen registrierung". Contract (opt-81): /v1/activate → 200 { key (exp = now + 2 h), until (the key's end),
// demoUntil: "2026-12-31" }; the broker closes the connection at the key's end; the Explorer says so plainly and offers "Reconnect" (a new
// activation, the same install, no e-mail asked again) — never a silent reconnect; after the demo's end the endpoint answers 410.
//   X1 after activate: settings().demoUntil is the demo's end (demoUntil), not the key's; settings().session.until is the key's end
//   X2 a start with an activated key that has ended: activation.needed (again: true — no e-mail asked again), no connect by itself;
//      with a key still valid: connects by itself
//   X3 connected to the demo with an activated key whose end has passed: status().demoSession.ended, and the connection is closed (no
//      reconnect loop)
//   X4 demoReconnect(): a new activation (the same install, no e-mail) and a connect to the demo with the new key
//   X5 the page: the banner #demo-ended with the button #demo-reconnect
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-sess-'));
const servers: Server[] = [];
after(async () => { for (const s of servers) await new Promise((r) => s.close(r)); rmSync(dir, { recursive: true, force: true }); });
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Req = { code: string; install: string; email?: string };
const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const keychain = () => ({ available: async () => true, encrypt: async (s: string) => Buffer.from('k:' + s).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

test('X1 demoUntil is the demo\'s end, the session has its own', async () => {
  const i = await issuer(7200);
  const h = createHandlers({ ...profile(i.url), crypt: keychain() } as never) as unknown as H;
  assert.equal((await h['activate']!({})).ok, true);
  const s = await h['settings']!();
  assert.equal(s.demoUntil, '2026-12-31');
  assert.ok(typeof s.session?.until === 'string' && Math.abs(Date.parse(s.session.until) - (Date.now() + 7200e3)) < 120e3, JSON.stringify(s.session));
});

test('X2 an ended key at start: a new session is needed, no e-mail again; a valid one connects by itself', async () => {
  const i = await issuer(1);
  const p = profile(i.url);
  assert.equal((await (createHandlers({ ...p, crypt: keychain() } as never) as unknown as H)['activate']!({ email: 'a@b.example', consent: true })).ok, true);
  await wait(1500);
  const s = await (createHandlers({ ...p, crypt: keychain() } as never) as unknown as H)['settings']!();
  assert.equal(s.activation?.needed, true);
  assert.equal(s.activation?.again, true);
  assert.notEqual(s.autoConnect, true);
  const j = await issuer(7200);
  const q = profile(j.url);
  assert.equal((await (createHandlers({ ...q, crypt: keychain() } as never) as unknown as H)['activate']!({})).ok, true);
  const t = await (createHandlers({ ...q, crypt: keychain() } as never) as unknown as H)['settings']!();
  assert.equal(t.activation?.needed, false);
  assert.equal(t.autoConnect, true);
});

test('X3 the key ends while connected: said, and closed', async () => {
  const i = await issuer(2);
  const r = recorder();
  const h = createHandlers({ ...profile(i.url), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['activate']!({})).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.notEqual((await h['status']!()).demoSession?.ended, true);
  await wait(2600);
  const st = await h['status']!();
  assert.equal(st.demoSession?.ended, true);
  await wait(100);
  assert.equal((await h['status']!()).connected, false, 'closed, no reconnect loop');
  assert.ok(r.closed >= 1);
});

test('X4 Reconnect: a new activation, the same install, then connected', async () => {
  const i = await issuer(2);
  const r = recorder();
  const h = createHandlers({ ...profile(i.url), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['activate']!({ email: 'a@b.example', consent: true })).ok, true);
  await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' });
  await wait(2600);
  assert.equal((await h['status']!()).demoSession?.ended, true);
  const a = await h['demoReconnect']!();
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(i.got.length, 2);
  assert.equal(i.got[1]!.install, i.got[0]!.install);
  assert.ok(!('email' in i.got[1]!), 'no e-mail again');
  assert.equal(r.seen.at(-1)!.accessKey, i.keys[1]);
  const st = await h['status']!();
  assert.equal(st.connected, true);
  assert.notEqual(st.demoSession?.ended, true);
});

test('X5 the banner', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(/id="demo-ended"/.test(html) && /id="demo-reconnect"/.test(html));
});
