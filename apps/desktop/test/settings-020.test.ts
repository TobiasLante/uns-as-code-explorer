// 0.2.0 oracle: settings.ts keeps three more things — whatsNewSeen (N1: the version whose changes the person said not to show again),
// updateCheck (U1: false = the app never asks GitHub for a newer release) and connections (C1: several named broker connections,
// each password only encrypted). Unknown or broken parts are dropped one by one, as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Crypt } from '../src/main/settings-types.ts';
import { loadSettings, saveSettings } from '../src/main/settings.ts';

let dir = '';
before(() => { dir = mkdtempSync(join(tmpdir(), 'ux-settings-020-')); });
after(() => rmSync(dir, { recursive: true, force: true }));
const keychain = (available = true): Crypt => ({
  available: async () => available,
  encrypt: async (p) => Buffer.from('k1:' + [...p].reverse().join(''), 'utf8'),
  decrypt: async (b) => { const s = b.toString('utf8'); if (!s.startsWith('k1:')) throw new Error('not my key'); return [...s.slice(3)].reverse().join(''); },
});

test('whatsNewSeen and updateCheck round-trip; updateCheck true is the default and is not written', async () => {
  const f = join(dir, 'a.json'), c = keychain();
  await saveSettings(f, { whatsNewSeen: '0.2.0', updateCheck: false }, c);
  assert.deepEqual(await loadSettings(f, c), { whatsNewSeen: '0.2.0', updateCheck: false });
  await saveSettings(f, { whatsNewSeen: '0.2.1', updateCheck: true }, c);
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { whatsNewSeen: '0.2.1' }, 'updateCheck true is the default: not in the file');
  assert.deepEqual(await loadSettings(f, c), { whatsNewSeen: '0.2.1' });
});

test('connections: several named ones round-trip, each password only encrypted, in the order given', async () => {
  const f = join(dir, 'b.json'), c = keychain();
  const connections = [
    { name: 'Test hub', connect: { kind: 'nats' as const, url: 'tls://test:4222', user: 'u1', password: 'pw-test-1', caFile: '/ca.pem' } },
    { name: 'Plant MQTT', connect: { kind: 'mqtt' as const, url: 'mqtt://plant:1883', user: 'u2', password: 'pw-plant-2' } },
  ];
  await saveSettings(f, { connections }, c);
  const text = readFileSync(f, 'utf8');
  for (const secret of ['pw-test-1', 'pw-plant-2']) assert.ok(!text.includes(secret), 'no password in plain text');
  assert.deepEqual((await loadSettings(f, c)).connections, connections);
});

test('connections: an entry without a name, with an unknown kind or without a url is dropped; the rest stays; a duplicate name keeps the first', async () => {
  const f = join(dir, 'c.json');
  writeFileSync(f, JSON.stringify({ connections: [
    { name: 'ok', connect: { kind: 'kafka', url: 'kafka://k:9092' } },
    { connect: { kind: 'nats', url: 'nats://x:4222' } },
    { name: 'bad kind', connect: { kind: 'amqp', url: 'amqp://x' } },
    { name: 'no url', connect: { kind: 'nats' } },
    { name: 'ok', connect: { kind: 'nats', url: 'nats://second:4222' } },
    'junk',
  ], whatsNewSeen: 7, updateCheck: 'no' }));
  assert.deepEqual(await loadSettings(f, keychain()), { connections: [{ name: 'ok', connect: { kind: 'kafka', url: 'kafka://k:9092' } }] }, 'whatsNewSeen not a string and updateCheck not a boolean are dropped too');
});

test('no keychain: the connections are kept without their passwords', async () => {
  const f = join(dir, 'd.json');
  const r = await saveSettings(f, { connections: [{ name: 'Hub', connect: { kind: 'nats', url: 'nats://h:4222', password: 'secret-9' } }] }, keychain(false));
  assert.equal(r.secretsStored, false);
  assert.ok(!readFileSync(f, 'utf8').includes('secret-9'));
  assert.deepEqual((await loadSettings(f, keychain(false))).connections, [{ name: 'Hub', connect: { kind: 'nats', url: 'nats://h:4222' } }]);
});
