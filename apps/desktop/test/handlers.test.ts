// The main-process handlers without Electron: a closed port is "unreachable", nothing is shown before a connection,
// and against a real NATS (Docker) the Topics rows fill. The page and the IPC bridge are covered by smoke/ui-smoke.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import { createHandlers } from '../src/main/handlers.ts';

test('before a connection: no rows, not connected; a closed port is unreachable', async () => {
  const h = createHandlers();
  assert.deepEqual(await h.topics([]), []);
  assert.deepEqual(await h.status(), { connected: false, url: '', topics: 0, messages: 0 });
  const r = await h.connect({ kind: 'nats', url: 'nats://127.0.0.1:1' });
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.reason, 'unreachable');
  assert.equal((await h.status()).connected, false);
});

test('connected to a real NATS: messages become rows, disconnect clears', async () => {
  const id = execFileSync('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine'], { encoding: 'utf8' }).trim();
  try {
    const port = execFileSync('docker', ['port', id, '4222'], { encoding: 'utf8' }).trim().split('\n')[0]!.split(':').at(-1)!;
    await new Promise((r) => setTimeout(r, 800));
    const h = createHandlers();
    const r = await h.connect({ kind: 'nats', url: `nats://127.0.0.1:${port}` });
    assert.deepEqual(r, { ok: true, url: `nats://127.0.0.1:${port}` });
    const pub = await connect({ servers: `127.0.0.1:${port}` });
    pub.publish('factory.werk1.sgm-004.telemetry.mouldTempC', new TextEncoder().encode('{"value":93.3}'));
    pub.publish('factory.werk1.sgm-004.telemetry.powerKw', new TextEncoder().encode('{"value":4.8}'));
    await pub.flush();
    await new Promise((x) => setTimeout(x, 300));
    const rows = await h.topics(['factory', 'factory.werk1', 'factory.werk1.sgm-004', 'factory.werk1.sgm-004.telemetry']);
    assert.deepEqual(rows.map((x) => x.label), ['factory', 'werk1', 'sgm-004', 'telemetry', 'mouldTempC', 'powerKw']);
    assert.equal(rows.find((x) => x.label === 'mouldTempC')?.last, '93.3');
    assert.deepEqual(await h.status(), { connected: true, url: `nats://127.0.0.1:${port}`, topics: 2, messages: 2, link: { state: 'open' } });   // 0.2.0 L1: the connection says what it does
    await h.disconnect();
    assert.deepEqual(await h.topics([]), []);
    await pub.close();
  } finally {
    execFileSync('docker', ['rm', '-f', id]);
  }
});
