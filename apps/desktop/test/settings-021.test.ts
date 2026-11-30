// UX-WS1 oracle (0.2.1, owner 28.10.2026: "NATS als Default-Einstellung"): with no broker saved and none in the defaults next to the
// app, the connect form holds the public demo broker — NATS over the websocket wss://nats-demo.uns-as-code.com, anonymous, read only.
// A saved broker, or one in the defaults file, stays as it was.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Crypt } from '../src/main/settings-types.ts';
import { saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-ws1-settings-')); });
after(() => rmSync(dir, { recursive: true, force: true }));

const keychain = (): Crypt => ({
  available: async () => true,
  encrypt: async (t) => Buffer.from([...Buffer.from(t, 'utf8')].map((b) => b ^ 0x5a)),
  decrypt: async (b) => Buffer.from([...b].map((x) => x ^ 0x5a)).toString('utf8'),
});

test('settings(): the connect form always holds the demo broker wss://nats-demo.uns-as-code.com (NATS) — nothing saved, a prepared download or a saved broker alike', async () => {
  const { createHandlers, DEFAULT_CONNECT } = await import('../src/main/handlers.ts');
  assert.deepEqual(DEFAULT_CONNECT, { kind: 'nats', url: 'wss://nats-demo.uns-as-code.com' });
  const none = join(dir, 'none.json');
  assert.deepEqual((await createHandlers({ settingsFile: none, crypt: keychain() }).settings()).connect, DEFAULT_CONNECT, 'nothing saved, no defaults file');
  const emptyDefaults = join(dir, 'empty-defaults.json'); writeFileSync(emptyDefaults, '{}');
  assert.deepEqual((await createHandlers({ settingsFile: none, crypt: keychain(), defaultsFile: emptyDefaults }).settings()).connect, DEFAULT_CONNECT, 'a defaults file without a broker');
  const prepared = join(dir, 'prepared-defaults.json'); writeFileSync(prepared, JSON.stringify({ connect: { kind: 'mqtt', url: 'mqtt://plant:1883' } }));
  // 0.2.3 UX-AK2 (owner 28.10.2026): the demo is the default even there
  assert.deepEqual((await createHandlers({ settingsFile: none, crypt: keychain(), defaultsFile: prepared }).settings()).connect, DEFAULT_CONNECT, 'a prepared download: the demo all the same');
  const own = join(dir, 'own.json'), c = keychain();
  await saveSettings(own, { connect: { kind: 'nats', url: 'nats://broker:4222' } }, c);
  assert.deepEqual((await createHandlers({ settingsFile: own, crypt: c }).settings()).connect, DEFAULT_CONNECT, 'a saved broker: the demo all the same (0.2.3)');
  const modelOnly = join(dir, 'model-only.json');
  await saveSettings(modelOnly, { model: { source: '/plant/osf-schemas', ref: 'next', site: 'werk1' } }, c);
  assert.deepEqual((await createHandlers({ settingsFile: modelOnly, crypt: c }).settings()).connect, DEFAULT_CONNECT, 'a saved model without a broker: the broker is the demo');
});
