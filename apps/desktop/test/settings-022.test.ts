// UX-AK1 oracle (0.2.2, owner 28.10.2026): the access key is kept like the password — only encrypted by the keychain, never as text in
// the settings file, in the last connection and in every saved one; and the app connects by itself at start when a connection worked
// before (never to the demo default nobody has a key for yet).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Crypt } from '../src/main/settings-types.ts';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-ak1-settings-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

const keychain = (available = true): Crypt => ({
  available: async () => available,
  encrypt: async (t) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a)),
  decrypt: async (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
});
const KEY = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ.eyJqdGkiOiJ0ZXN0In0.c2lnbmF0dXJl';

test('the access key is stored only encrypted (last connection and saved ones) and comes back', async () => {
  const f = join(dir, 'a.json'), c = keychain();
  const r = await saveSettings(f, { connect: { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: KEY }, connections: [{ name: 'Demo', connect: { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com', accessKey: KEY } }] }, c);
  assert.deepEqual(r, { saved: true, secretsStored: true });
  const text = readFileSync(f, 'utf8');
  assert.doesNotMatch(text, /eyJ0eXAi/, 'no key as text in the file');
  assert.doesNotMatch(text, /"accessKey"/);
  const s = await loadSettings(f, c);
  assert.equal(s.connect?.accessKey, KEY);
  assert.equal(s.connections?.[0]?.connect.accessKey, KEY);
});

test('without a keychain the key is not written at all, and the save says so', async () => {
  const f = join(dir, 'b.json');
  const r = await saveSettings(f, { connect: { kind: 'nats', url: 'wss://x', accessKey: KEY } }, keychain(false));
  assert.deepEqual(r, { saved: true, secretsStored: false });
  assert.doesNotMatch(readFileSync(f, 'utf8'), /eyJ0eXAi|accessKey/);
});

// 0.2.3 UX-AK2 (owner 28.10.2026, spec change: "wss … soll als default kommen … den rest als default raus werfen"): the start connects by itself when the DEMO worked
// with a key before — the key is kept for the demo (encrypted) and comes back in the form; any other broker never auto-connects.
test('settings(): autoConnect only when the demo worked with a key before; the form knows a key is kept (finding 6: never the key itself)', async () => {
  const { createHandlers, DEFAULT_CONNECT } = await import('../src/main/handlers.ts');
  const c = keychain();
  const none = join(dir, 'none.json');
  assert.notEqual((await createHandlers({ settingsFile: none, crypt: c }).settings()).autoConnect, true, 'first start: no key yet');
  const other = join(dir, 'other.json');
  await saveSettings(other, { connect: { kind: 'nats', url: 'nats://plant:4222' } }, c);
  assert.notEqual((await createHandlers({ settingsFile: other, crypt: c }).settings()).autoConnect, true, 'another broker never auto-connects');
  const used = join(dir, 'used.json');
  await saveSettings(used, { demoAccessKey: KEY }, c);
  assert.doesNotMatch(readFileSync(used, 'utf8'), /eyJ0eXAi/, 'the demo key only encrypted');
  const s = await createHandlers({ settingsFile: used, crypt: c }).settings();
  assert.equal(s.autoConnect, true);
  assert.deepEqual(s.connect, { ...DEFAULT_CONNECT, hasAccessKey: true });
  assert.doesNotMatch(JSON.stringify(s), /eyJ0eXAi/, 'finding 6: the key stays in the main process');
});
