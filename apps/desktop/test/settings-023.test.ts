// UX-AK2 oracle (0.2.3, owner 28.10.2026 "du machst wieder mal 80 %": an UPDATED install kept its old hub connection, the demo
// appeared nowhere, and a pasted key next to an old creds file was ignored silently). The demo broker is always one pick away:
// a built-in entry "UNS-as-Code demo" first in the saved connections — never written to the settings file, never deletable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Crypt } from '../src/main/settings-types.ts';
import { saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-ak2-')); });
after(() => rmSync(dir, { recursive: true, force: true }));
const keychain = (): Crypt => ({ available: async () => true, encrypt: async (t) => Buffer.from(t, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') });

test('the demo is the first saved connection — fresh, and on an install that kept an old hub connection', async () => {
  const { createHandlers, DEMO_CONNECTION } = await import('../src/main/handlers.ts');
  assert.deepEqual(DEMO_CONNECTION, { name: 'UNS-as-Code demo', connect: { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com' } });
  const c = keychain();
  assert.deepEqual((await createHandlers({ settingsFile: join(dir, 'none.json'), crypt: c }).settings()).connections, [DEMO_CONNECTION], 'fresh');
  const old = join(dir, 'old.json');
  const hub = { kind: 'nats' as const, url: 'tls://192.0.2.99:38110', credsFile: 'C:\\x\\explorer.creds', caFile: 'C:\\x\\ca.pem' };
  await saveSettings(old, { connect: hub, connections: [{ name: 'test', connect: hub }] }, c);
  const s = await createHandlers({ settingsFile: old, crypt: c }).settings();
  assert.deepEqual(s.connections?.map((x) => x.name), ['UNS-as-Code demo', 'test'], 'the old install: demo first, its own after');
  assert.equal(s.connect?.url, 'wss://nats-demo.uns-as-code.com', 'the form holds the demo, not the old hub (owner: wss is the default)');
  assert.notEqual(s.autoConnect, true, 'no key for the demo yet: no auto connect to anything');
});

// owner 28.10.2026 on 0.2.3: "ich kann den token nicht speichern wenn ich unter save gehe" — picking the demo puts its name in
// "Save as", and Save refused it. Saving under the demo's name keeps its KEY (only encrypted); its URL stays the demo's.
// finding 6 (0.2.15, contract change): the key is kept only when the URL is the demo's — Save under the demo's name with another URL
// is refused (it stored an arbitrary key as the demo key); the page sees hasAccessKey, never the key.
test('the demo entry is not deletable, its URL fixed; Save under its name keeps the key (empty key: forgotten)', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const f = join(dir, 'save.json'), c = keychain();
  const h = createHandlers({ settingsFile: f, crypt: c });
  await h.saveConnection('mine', { kind: 'nats', url: 'nats://a:4222' });
  assert.doesNotMatch(readFileSync(f, 'utf8'), /UNS-as-Code demo|nats-demo/, 'not in the file');
  await h.deleteConnection('UNS-as-Code demo');
  assert.equal((await h.settings()).connections?.[0]?.name, 'UNS-as-Code demo');
  const KEY = 'eyJ0eXAiOiJKV1QifQ.eyJzdWIiOiJ1In0.c2ln';
  const evil = await h.saveConnection('UNS-as-Code demo', { kind: 'nats', url: 'nats://evil:4222', accessKey: KEY });
  assert.equal(evil.ok, false, 'another URL under the demo name is refused');
  assert.notEqual((await h.settings()).autoConnect, true, 'and no key was kept');
  const r = await h.saveConnection('UNS-as-Code demo', { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: KEY });
  assert.equal(r.ok, true, 'Save on the demo works');
  const s = await h.settings();
  assert.deepEqual(s.connections?.[0], { name: 'UNS-as-Code demo', connect: { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', hasAccessKey: true } }, 'the key kept, the URL still the demo');
  assert.equal(s.autoConnect, true, 'the next start connects');
  assert.doesNotMatch(readFileSync(f, 'utf8'), /eyJ0eXAi|nats-demo|evil/, 'only encrypted, and no demo entry in the file');
  await h.saveConnection('UNS-as-Code demo', { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com' });
  assert.equal((await h.settings()).connect?.hasAccessKey, undefined, 'Save with an empty key forgets it');
});
