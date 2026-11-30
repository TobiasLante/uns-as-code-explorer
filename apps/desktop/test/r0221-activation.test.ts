// Desktop oracle 0.2.21 "activation on first start" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 (direct): "für 4 wochen kein user anlegen lassen … sehr niederschwellig … einmal schlüssel" → "das passt" → "freiwillig
// für updates und sowas, keine sales aktivitäten … über die uns-as-code.com und die .150 (k8s) damit es redundant ist die ausgabe des
// schlüssels". Contract with opt-81 (accepted 18.11.): POST <endpoint> {code, install, app, os, email?, consent?} → 200 {key, until} |
// 403 code | 410 ended | 429 rate (retryAfter) | 5xx/timeout → the next endpoint. The download carries the code and the endpoints
// (explorer-defaults.json "activation"), never a broker key; nothing of it is in the code.
//   V1 configured, nothing stored: settings().activation.needed; the demo has no key; no connect by itself
//   V2 activate() without e-mail: the first endpoint gets code, install (a UUID v4), app, os — no e-mail; then the demo has a key, connects by
//      itself, demoUntil from the key, and a connect to the demo uses that key
//   V3 an e-mail goes only with consent; without consent it is not sent
//   V4 the first endpoint fails (5xx, or unreachable) → the second; both get the same install
//   V5 403 / 410 / 429: plain messages (the code, the demo ended, try again in N minutes); nothing stored
//   V6 the install stays the same across starts (same settings file)
//   V7 an endpoint that is neither https nor the loopback is never contacted
//   V8 the page has the dialog #activate with #act-email, #act-consent, #act-go
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers, DEFAULT_CONNECT } from '../src/main/handlers.ts';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';

const app = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-act-'));
const servers: Server[] = [];
after(async () => { for (const s of servers) await new Promise((r) => s.close(r)); rmSync(dir, { recursive: true, force: true }); });
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Req = { code: string; install: string; app: string; os: string; email?: string; consent?: boolean };
const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const KEY = jwt({ name: 'se-abc', exp: Date.parse('2026-12-31T00:00:00Z') / 1000, nats: { tags: ['edition:special'] } });
const keychain = () => ({ available: async () => true, encrypt: async (s: string) => Buffer.from('k:' + s).toString('base64'), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) });
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** a fake issuing endpoint: answers with status/body, records the requests */
async function endpoint(answer: (r: Req) => { status: number; body: unknown }): Promise<{ url: string; got: Req[] }> {
  const got: Req[] = [];
  const s = createServer((req: IncomingMessage, res: ServerResponse) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const r = JSON.parse(b) as Req;
      got.push(r);
      const a = answer(r);
      res.writeHead(a.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(a.body));
    });
  });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1/activate`, got };
}
function profile(endpoints: string[]): { settingsFile: string; defaultsFile: string } {
  const d = mkdtempSync(join(dir, 'p-'));
  const defaultsFile = join(d, 'explorer-defaults.json');
  writeFileSync(defaultsFile, JSON.stringify({ activation: { code: 'ACT-CODE-1', endpoints } }));
  return { settingsFile: join(d, 'settings.json'), defaultsFile };
}
function recorder(): { seen: ConnectOptions[]; connectorFor: () => Connector } {
  const seen: ConnectOptions[] = [];
  return { seen, connectorFor: () => ({ kind: 'nats', async connect(o: ConnectOptions) { seen.push(o); }, async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [] }), async close() {} }) as Connector };
}
const ok = () => ({ status: 200, body: { key: KEY, until: '2026-12-31' } });

test('V1 configured, nothing stored: activation needed', async () => {
  const e = await endpoint(ok);
  const h = createHandlers({ ...profile([e.url]), crypt: keychain() } as never) as unknown as H;
  const s = await h['settings']!();
  assert.equal(s.activation?.needed, true);
  assert.notEqual(s.connect.hasAccessKey, true);
  assert.notEqual(s.autoConnect, true);
  assert.equal(e.got.length, 0, 'nothing sent before the person says so');
});

test('V2 activate without e-mail: the key is stored and used for the demo', async () => {
  const e = await endpoint(ok);
  const r = recorder();
  const h = createHandlers({ ...profile([e.url]), crypt: keychain(), connectorFor: r.connectorFor, appVersion: '0.2.21' } as never) as unknown as H;
  const a = await h['activate']!({});
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(e.got.length, 1);
  const q = e.got[0]!;
  assert.equal(q.code, 'ACT-CODE-1');
  assert.match(q.install, UUID4);
  assert.equal(q.app, '0.2.21');
  assert.ok(['win32', 'linux', 'darwin'].includes(q.os));
  assert.ok(!('email' in q) && !('consent' in q), JSON.stringify(q));
  const s = await h['settings']!();
  assert.equal(s.activation?.needed, false);
  assert.equal(s.connect.hasAccessKey, true);
  assert.equal(s.autoConnect, true);
  assert.equal(s.demoUntil, '2026-12-31');
  assert.ok(!JSON.stringify(s).includes(KEY.split('.')[1]!), 'the key never reaches the page');
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.equal(r.seen.at(-1)!.accessKey, KEY);
});

test('V3 e-mail only with consent', async () => {
  const e = await endpoint(ok);
  const h1 = createHandlers({ ...profile([e.url]), crypt: keychain() } as never) as unknown as H;
  assert.equal((await h1['activate']!({ email: 'a@b.example', consent: true })).ok, true);
  assert.equal(e.got.at(-1)!.email, 'a@b.example');
  assert.equal(e.got.at(-1)!.consent, true);
  const h2 = createHandlers({ ...profile([e.url]), crypt: keychain() } as never) as unknown as H;
  assert.equal((await h2['activate']!({ email: 'a@b.example', consent: false })).ok, true);
  assert.ok(!('email' in e.got.at(-1)!), 'no consent, no e-mail');
});

test('V4 the first endpoint fails → the second, the same install', async () => {
  const bad = await endpoint(() => ({ status: 503, body: { error: 'down' } }));
  const good = await endpoint(ok);
  const h = createHandlers({ ...profile([bad.url, good.url]), crypt: keychain() } as never) as unknown as H;
  assert.equal((await h['activate']!({})).ok, true);
  assert.equal(bad.got.length, 1); assert.equal(good.got.length, 1);
  assert.equal(bad.got[0]!.install, good.got[0]!.install);
  const h2 = createHandlers({ ...profile(['http://127.0.0.1:1/v1/activate', good.url]), crypt: keychain() } as never) as unknown as H;
  assert.equal((await h2['activate']!({})).ok, true, 'an unreachable endpoint → the next');
});

test('V5 403 / 410 / 429: plain messages, nothing stored', async () => {
  for (const [status, body, re] of [[403, { error: 'code' }, /code/i], [410, { error: 'ended' }, /ended|over/i], [429, { error: 'rate', retryAfter: 600 }, /10 minutes/]] as const) {
    const e = await endpoint(() => ({ status, body }));
    const h = createHandlers({ ...profile([e.url]), crypt: keychain() } as never) as unknown as H;
    const a = await h['activate']!({});
    assert.equal(a.ok, false);
    assert.match(a.message, re, `${status}: ${a.message}`);
    assert.equal((await h['settings']!()).activation?.needed, true);
  }
});

test('V6 the install stays across starts', async () => {
  const e = await endpoint(() => ({ status: 503, body: {} }));
  const p = profile([e.url]);
  await (createHandlers({ ...p, crypt: keychain() } as never) as unknown as H)['activate']!({});
  await (createHandlers({ ...p, crypt: keychain() } as never) as unknown as H)['activate']!({});
  assert.equal(e.got.length, 2);
  assert.equal(e.got[0]!.install, e.got[1]!.install);
});

// oracle fix before green (opt-b3): the test's fetcher passed the URL only — the request went out as a GET without body; it hands the
// request on as given now (the assertion is unchanged)
test('V7 never an endpoint without https (except the loopback)', async () => {
  const good = await endpoint(ok);
  const h = createHandlers({ ...profile(['http://issuer.example/v1/activate', good.url]), crypt: keychain(), fetcher: async (u: string, init?: RequestInit) => { if (!String(u).startsWith('http://127.0.0.1')) throw new Error(`contacted ${u}`); return fetch(u, init); } } as never) as unknown as H;
  const a = await h['activate']!({});
  assert.equal(a.ok, true, JSON.stringify(a));
});

test('V8 the dialog', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const d = html.slice(html.indexOf('<dialog id="activate"'));
  assert.ok(html.includes('<dialog id="activate"'));
  for (const id of ['act-email', 'act-consent', 'act-go']) assert.ok(d.slice(0, 4000).includes(`id="${id}"`), id);
});

// V9 (opt-81 18./19.11.: the issuer answers 403 {error:"revoked"} when the admin blocked this installation, 400 {error:"bad request"}): plain
// messages; revoked says the installation was blocked (not "the code"), nothing stored
test('V9 revoked and bad request: plain messages', async () => {
  for (const [status, body, re] of [[403, { error: 'revoked' }, /blocked/i], [400, { error: 'bad request' }, /could not be read|bad request|update/i]] as const) {
    const e = await endpoint(() => ({ status, body }));
    const h = createHandlers({ ...profile([e.url]), crypt: keychain() } as never) as unknown as H;
    const a = await h['activate']!({});
    assert.equal(a.ok, false);
    assert.match(a.message, re, `${status}: ${a.message}`);
    if (status === 403) assert.ok(!/activation code/i.test(a.message), 'not the code message');
    assert.equal((await h['settings']!()).activation?.needed, true);
  }
});

// V10 (LAN test against the real issuer 19.11.: an activated 2-hour key showed "Special Edition until 19 Nov" — the key's end): with an
// activation, the edition badge names the demo's end the issuer gave (demoUntil), not the session key's
test('V10 the badge names the demo\'s end, not the session\'s', async () => {
  const sessionKey = jwt({ name: 'se-x', exp: Math.floor(Date.now() / 1000) + 7200, nats: { tags: ['edition:special'] } });
  const e = await endpoint(() => ({ status: 200, body: { key: sessionKey, until: new Date(Date.now() + 7200e3).toISOString(), demoUntil: '2026-12-31' } }));
  const r = recorder();
  const h = createHandlers({ ...profile([e.url]), crypt: keychain(), connectorFor: r.connectorFor } as never) as unknown as H;
  assert.equal((await h['activate']!({})).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' })).ok, true);
  assert.deepEqual((await h['status']!()).edition, { name: 'Special Edition', until: '2026-12-31' });
});
