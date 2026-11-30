// Desktop oracle 0.2.21 "the activation's key for the demo, never an old one silently" (opt-b3, 19.11.2026) — written BEFORE the code; never
// edit it to make it pass. opt-81 19.11.2026 (relaying the owner, "auf der .69 läuft es unter Windows!!!"): the broker saw one Explorer with
// name_tag "tobias" (an old personal key, valid to 27.11.) and the issuer no win32 activation at all — found in handlers.ts: the demo's key
// is longestKey([stored, activated, shipped]) and activation.needed is false while any stored demo key is valid, so a key kept in the old
// profile beats the 2-hour key and the activation never runs. Rule (opt-81 asked to decide): in a download with an activation, the demo
// broker uses the activation's key; a personal key only when typed for that connection — and the page says which key is in use.
//   K1 an old profile with a stored personal demo key: activation still needed, no connect by itself
//   K2 after activate(): a connect to the demo (no key typed) uses the activation's key, not the stored personal one
//   K3 a key typed for the demo is used for that connection; status().demoKey names it: {kind:'personal', name, until} — with the
//      activation's key {kind:'activation', until}
//   K4 useDemoActivation(): the stored personal demo key is dropped; activation needed again (when no valid activation key is held)
//   K5 the page: a "Use the demo activation" button (#use-activation) and the key in use shown (#demo-key)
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
const dir = mkdtempSync(join(tmpdir(), 'ux-actkey-'));
const servers: Server[] = [];
after(async () => { for (const s of servers) await new Promise((r) => s.close(r)); rmSync(dir, { recursive: true, force: true }); });
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const PERSONAL = jwt({ name: 'tobias', exp: Math.floor(Date.now() / 1000) + 8 * 86400 });
const SESSION = jwt({ name: 'se-x', exp: Math.floor(Date.now() / 1000) + 7200, nats: { tags: ['edition:special'] } });
const enc = (s: string) => Buffer.from('k:' + s).toString('base64');
const keychain = () => ({ available: async () => true, encrypt: async (s: string) => enc(s), decrypt: async (b: string) => Buffer.from(b, 'base64').toString().slice(2) });

async function issuer(): Promise<string> {
  const s = createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ key: SESSION, until: new Date(Date.now() + 7200e3).toISOString(), demoUntil: '2026-12-31' })); }); });
  servers.push(s);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return `http://127.0.0.1:${(s.address() as { port: number }).port}/v1/activate`;
}
/** a profile from an older build: the personal key typed once for the demo is kept (encrypted) in the settings */
async function oldProfile() {
  const d = mkdtempSync(join(dir, 'p-'));
  writeFileSync(join(d, 'explorer-defaults.json'), JSON.stringify({ activation: { code: 'ACT-CODE-1', endpoints: [await issuer()] } }));
  writeFileSync(join(d, 'settings.json'), JSON.stringify({ demoAccessKeyEnc: enc(PERSONAL) }));
  const seen: ConnectOptions[] = [];
  const connectorFor = () => ({ kind: 'nats', async connect(o: ConnectOptions) { seen.push(o); }, async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [] }), async close() {} }) as Connector;
  const h = createHandlers({ settingsFile: join(d, 'settings.json'), defaultsFile: join(d, 'explorer-defaults.json'), crypt: keychain(), connectorFor } as never) as unknown as H;
  return { h, seen };
}
const demo = { kind: 'nats', url: DEFAULT_CONNECT.url, stored: 'UNS-as-Code demo' };

test('K1 an old personal demo key: activation still needed', async () => {
  const { h } = await oldProfile();
  const s = await h['settings']!();
  assert.equal(s.activation?.needed, true, JSON.stringify(s.activation));
  assert.notEqual(s.autoConnect, true);
});

test('K2 K3 the activation\'s key for the demo; a typed key only when typed', async () => {
  const { h, seen } = await oldProfile();
  assert.equal((await h['activate']!({})).ok, true);
  assert.equal((await h['connect']!(demo)).ok, true);
  assert.equal(seen.at(-1)!.accessKey, SESSION, 'the 2-hour key, not the old personal one');
  const k = (await h['status']!()).demoKey;
  assert.equal(k?.kind, 'activation', JSON.stringify(k));
  assert.match(String(k?.until), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal((await h['connect']!({ ...demo, accessKey: PERSONAL })).ok, true);
  assert.equal(seen.at(-1)!.accessKey, PERSONAL, 'typed for this connection');
  const p = (await h['status']!()).demoKey;
  assert.deepEqual({ kind: p?.kind, name: p?.name }, { kind: 'personal', name: 'tobias' });
  assert.match(String(p?.until), /^\d{4}-\d{2}-\d{2}/);
  // the next connect without a typed key: the activation's key again
  assert.equal((await h['connect']!(demo)).ok, true);
  assert.equal(seen.at(-1)!.accessKey, SESSION);
});

test('K4 use the demo activation: the stored personal key is dropped', async () => {
  const { h } = await oldProfile();
  const r = await h['useDemoActivation']!();
  assert.equal(r.ok, true);
  assert.equal(r.needed, true);
  const s = await h['settings']!();
  assert.equal(s.activation?.needed, true);
  assert.notEqual(s.connect.hasAccessKey, true, 'no stored demo key left');
});

test('K5 the page: the button and the key in use', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(html.includes('id="use-activation"'));
  assert.ok(html.includes('id="demo-key"'));
});
