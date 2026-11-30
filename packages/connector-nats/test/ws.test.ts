// UX-WS1 oracle (0.2.1, owner 28.10.2026: the public demo broker wss://nats-demo.uns-as-code.com is NATS over a websocket behind
// Cloudflare): the NATS connector speaks ws:// and wss:// as a websocket — before, it dialled plain TCP 4222 of the same host.
// The server is configured like the demo bridge on .150: the websocket is the anonymous read-only user (subscribe > without $JS / $SYS,
// stream infos and short-lived consumers, no publish); the TEST publishes over its own TCP user.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket as WsShim } from 'ws';
import { connect, headers } from 'nats';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector } from '../src/index.ts';

// Node 20 (the test runner) has no global WebSocket; Electron, where the app runs, has one
(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;

const IMAGE = 'nats:2.10-alpine';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 8000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }

const CONF = `
listen: 0.0.0.0:4222
jetstream { store_dir: /tmp/js }
websocket { port: 8080, no_tls: true, no_auth_user: demo }
accounts {
  DEMO: {
    jetstream: { max_file: 64MB, max_memory: 16MB, max_consumers: 100 }
    users: [
      { user: demo, allowed_connection_types: ["WEBSOCKET"], permissions: {
          publish: { allow: ["$JS.API.INFO", "$JS.API.STREAM.INFO.*", "$JS.API.STREAM.NAMES", "$JS.API.STREAM.LIST",
                             "$JS.API.CONSUMER.CREATE.>", "$JS.API.CONSUMER.INFO.>", "$JS.API.CONSUMER.MSG.NEXT.>",
                             "$JS.API.CONSUMER.DELETE.>", "$JS.API.DIRECT.GET.>"] }
          subscribe: { allow: [">"], deny: ["$JS.>", "$SYS.>"] } } }
      { user: feeder, password: feedpw, allowed_connection_types: ["STANDARD"] }
    ]
  }
}
`;

let dir = '', id = '', tcp = '', ws = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-ws1-'));
  writeFileSync(join(dir, 'nats.conf'), CONF);
  chmodSync(join(dir, 'nats.conf'), 0o644);
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', '-p', '127.0.0.1::8080', '-v', `${dir}:/c:ro`, IMAGE, '-c', '/c/nats.conf']);
  // docker 29 under load publishes the ports a moment after `run -d` returns
  const port = async (p: string) => { for (let i = 0; ; i++) { try { return sh('docker', ['port', id, p]).split('\n')[0]!.split(':').at(-1)!; } catch (e) { if (i > 50) throw e; await wait(100); } } };
  tcp = `127.0.0.1:${await port('4222')}`;
  ws = `127.0.0.1:${await port('8080')}`;
  for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
});
after(() => {
  try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
});

test('ws://: history and live messages arrive over the websocket, with their stream, on the read-only demo user', async () => {
  const pub = await connect({ servers: tcp, user: 'feeder', pass: 'feedpw' });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'FACTORY_TELEMETRY', subjects: ['factory.*.*.telemetry.>'] });
  await jsm.streams.add({ name: 'BUSINESS', subjects: ['business.>'] });
  const js = pub.jetstream();
  await js.publish('factory.werk1.sgm-004.telemetry.temperature', new TextEncoder().encode('{"value":72.3}'));
  await js.publish('business.erp.order.4711', new TextEncoder().encode('{"order":"4711"}'));

  const c = createNatsConnector();
  await c.connect({ url: `ws://${ws}` });
  assert.equal(c.info().link?.state ?? 'open', 'open');
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info().streams.map((s) => s.name).sort(), ['BUSINESS', 'FACTORY_TELEMETRY'], 'the stream infos are read');
  await until(() => got.filter((m) => m.meta?.['history'] === 'true').length >= 2);
  const hist = got.filter((m) => m.meta?.['history'] === 'true');
  assert.deepEqual(hist.map((m) => m.topic).sort(), ['business.erp.order.4711', 'factory.werk1.sgm-004.telemetry.temperature'], 'the history comes over the websocket');
  assert.equal(hist.find((m) => m.topic.startsWith('business.'))?.meta?.['stream'], 'BUSINESS');

  pub.publish('factory.werk1.sgm-004.telemetry.pressure', new TextEncoder().encode('{"value":4.2}'));
  await pub.flush();
  await until(() => got.some((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure'));
  const live = got.find((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure');
  assert.ok(live, 'a live message arrives');
  assert.equal(new TextDecoder().decode(live.payload), '{"value":4.2}');
  assert.equal(live.meta?.['stream'], 'FACTORY_TELEMETRY');
  assert.equal(got.filter((m) => m.topic.startsWith('$') || m.topic.startsWith('_INBOX.')).length, 0, 'no internal subjects');
  assert.equal(c.info().url, `ws://${ws}`);
  await c.close();
  await pub.close();
});

test('ws:// without a port (like wss://nats-demo.uns-as-code.com): the websocket port, never a TCP dial to 4222', async () => {
  const c = createNatsConnector();
  // nothing listens on 127.0.0.1:80 here; before UX-WS1 the URL became TCP 127.0.0.1:4222
  await assert.rejects(c.connect({ url: 'ws://127.0.0.1' }), (e: unknown) => {
    assert.ok(e instanceof ConnectError, String(e));
    assert.doesNotMatch((e as Error).message, /:4222/, 'no TCP dial to the NATS default port');
    assert.match((e as Error).message, /websocket/i, 'the message says it was the websocket that failed (the owner saw "connect ENETUNREACH …:4222")');
    return true;
  });
});

// 0.2.5 UX-BF1 (owner 29.10.2026: "das baut sich nur sehr langsam ab"): the demo bridge was filled once from the hub — a value the hub
// stored weeks ago carries that time in Uns-Stored-At, and the history shows it, not the moment the bridge copied it
test('history: a message with Uns-Stored-At shows that time; without it, or with no time in it, the time the stream stored it', async () => {
  const pub = await connect({ servers: tcp, user: 'feeder', pass: 'feedpw' });
  const js = pub.jetstream();
  const h = (v: string) => { const x = headers(); x.set('Uns-Stored-At', v); return x; };
  await js.publish('business.erp.order.bf-1', new TextEncoder().encode('{}'), { headers: h('2026-10-01T10:00:00.000Z') });
  await js.publish('business.erp.order.bf-2', new TextEncoder().encode('{}'), { headers: h('not a time') });
  const before = Date.now();
  await js.publish('business.erp.order.bf-3', new TextEncoder().encode('{}'));
  const c = createNatsConnector();
  await c.connect({ url: `ws://${ws}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  await until(() => ['bf-1', 'bf-2', 'bf-3'].every((k) => got.some((m) => m.topic.endsWith(k))));
  const at = (k: string) => got.find((m) => m.topic.endsWith(k) && m.meta?.['history'] === 'true')?.receivedAt ?? NaN;
  assert.equal(at('bf-1'), Date.parse('2026-10-01T10:00:00.000Z'), 'the time from the hub');
  assert.ok(at('bf-2') >= before - 5000 && at('bf-2') <= Date.now(), 'no time in the header: the stream time');
  assert.ok(at('bf-3') >= before - 5000 && at('bf-3') <= Date.now(), 'no header: the stream time');
  await c.close();
  await pub.close();
});

test('tcp: nats:// still connects over TCP (unchanged)', async () => {
  const c = createNatsConnector();
  await c.connect({ url: `nats://${tcp}`, user: 'feeder', password: 'feedpw' });
  await c.close();
});
