// 0.2.0 C1 oracle: handlers.saveConnection / deleteConnection — several named broker connections in the settings; saving a name
// that exists replaces it in place; an empty name or a connection without url is refused; deleting an unknown name changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers, DEMO_CONNECTION } from '../src/main/handlers.ts';

const crypt = { available: async () => true, encrypt: async (p: string) => Buffer.from('k:' + p), decrypt: async (b: Buffer) => b.toString().slice(2) };

test('save two, replace one in place, delete one; the list keeps the order of first saving', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ux-conn-')), 'settings.json');
  const h = createHandlers({ settingsFile: file, crypt });
  assert.deepEqual(await h.saveConnection('Test hub', { kind: 'nats', url: 'tls://test:4222', password: 'p1' }), { ok: true });
  assert.deepEqual(await h.saveConnection('Plant MQTT', { kind: 'mqtt', url: 'mqtt://plant:1883' }), { ok: true });
  await h.saveConnection('Test hub', { kind: 'nats', url: 'tls://test2:4222', password: 'p2' });
  // 0.2.3 UX-AK2 (owner 28.10.2026): the built-in demo is always first
  // finding 6 (0.2.15): the page learns that a password is stored (hasPassword), never the password
  assert.deepEqual((await h.settings()).connections, [
    DEMO_CONNECTION,
    { name: 'Test hub', connect: { kind: 'nats', url: 'tls://test2:4222', hasPassword: true } },
    { name: 'Plant MQTT', connect: { kind: 'mqtt', url: 'mqtt://plant:1883' } },
  ]);
  await h.deleteConnection('Test hub');
  assert.deepEqual((await h.settings()).connections, [DEMO_CONNECTION, { name: 'Plant MQTT', connect: { kind: 'mqtt', url: 'mqtt://plant:1883' } }]);
  await h.deleteConnection('nope');
  assert.deepEqual((await h.settings()).connections?.map((c) => c.name), ['UNS-as-Code demo', 'Plant MQTT']);
});

test('an empty name or a connection without url is refused with a reason; nothing is written', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'ux-conn2-')), 'settings.json');
  const h = createHandlers({ settingsFile: file, crypt });
  assert.deepEqual(await h.saveConnection('  ', { kind: 'nats', url: 'nats://x:4222' }), { ok: false, message: 'give the connection a name' });
  assert.deepEqual(await h.saveConnection('X', { kind: 'nats', url: '' }), { ok: false, message: 'a connection needs a URL' });
  assert.deepEqual((await h.settings()).connections, [DEMO_CONNECTION], 'only the built-in demo');
});
