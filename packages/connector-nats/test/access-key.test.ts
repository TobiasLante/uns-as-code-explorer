// UX-AK1 oracle (0.2.2, owner 28.10.2026: "das mit den creds ist so scheisse" — no file to carry to every machine): the access key is
// one line, a bearer user JWT of the demo bridge's own operator, pasted into the connect form. The server here is built like the
// bridge on .150: operator mode, account DEMO, the listener read only and websocket only; the TEST publishes with its own user.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket as WsShim } from 'ws';
import { connect, credsAuthenticator } from 'nats';
import type { Message } from '@uns-explorer/core';
import { ConnectError } from '@uns-explorer/connector-api';
import { createNatsConnector } from '../src/index.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 8000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }

// the operator, account and users of the bridge, made by nsc in nats-box (as add-listener.sh does on .150)
const NSC = `set -e
export NSC_HOME=/w/nsc NKEYS_PATH=/w/nsc/keys HOME=/w/nsc
nsc env -s /w/nsc/store >/dev/null 2>&1
nsc add operator --name T_OP --sys >/dev/null 2>&1
nsc add account --name DEMO >/dev/null 2>&1
nsc edit account --name DEMO --js-disk-storage 64M --js-mem-storage 16M --js-streams 5 --js-consumer 100 >/dev/null 2>&1
nsc add user --account DEMO --name feeder >/dev/null 2>&1
nsc add user --account DEMO --name listener --bearer --allow-sub ">" --deny-sub '$JS.>,$SYS.>' \\
  --allow-pub '$JS.API.INFO,$JS.API.STREAM.INFO.*,$JS.API.STREAM.NAMES,$JS.API.STREAM.LIST,$JS.API.CONSUMER.CREATE.>,$JS.API.CONSUMER.INFO.>,$JS.API.CONSUMER.MSG.NEXT.>,$JS.API.CONSUMER.DELETE.>,$JS.API.DIRECT.GET.>' >/dev/null 2>&1
nsc edit user --account DEMO --name listener --conn-type WEBSOCKET >/dev/null 2>&1
nsc generate creds --account DEMO --name feeder > /w/feeder.creds
nsc generate creds --account DEMO --name listener | sed -n 2p > /w/listener.key
nsc generate config --mem-resolver --config-file /w/resolver.conf --force >/dev/null 2>&1
chmod -R a+rX /w
`;

let dir = '', id = '', tcp = '', ws = '', key = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-ak1-'));
  chmodSync(dir, 0o777);
  sh('docker', ['run', '--rm', '-u', `${process.getuid!()}:${process.getgid!()}`, '-v', `${dir}:/w`, 'natsio/nats-box:0.14.5', 'sh', '-c', NSC]);
  writeFileSync(join(dir, 'nats.conf'), 'listen: 0.0.0.0:4222\njetstream { store_dir: /tmp/js }\nwebsocket { port: 8080, no_tls: true }\ninclude resolver.conf\n');
  chmodSync(join(dir, 'nats.conf'), 0o644);
  key = readFileSync(join(dir, 'listener.key'), 'utf8').trim();
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', '-p', '127.0.0.1::8080', '-v', `${dir}:/c:ro`, 'nats:2.10-alpine', '-c', '/c/nats.conf']);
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

test('the access key alone (one line, no file) connects over the websocket: streams, history and live messages', async () => {
  assert.match(key, /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/, 'the key is one JWT line');
  const pub = await connect({ servers: tcp, authenticator: credsAuthenticator(readFileSync(join(dir, 'feeder.creds'))) });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'FACTORY_TELEMETRY', subjects: ['factory.*.*.telemetry.>'] });
  await pub.jetstream().publish('factory.werk1.sgm-004.telemetry.temperature', new TextEncoder().encode('{"value":72.3}'));

  const c = createNatsConnector();
  await c.connect({ url: `ws://${ws}`, accessKey: key });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info().streams.map((s) => s.name), ['FACTORY_TELEMETRY']);
  await until(() => got.some((m) => m.meta?.['history'] === 'true'));
  assert.ok(got.some((m) => m.meta?.['history'] === 'true' && m.topic === 'factory.werk1.sgm-004.telemetry.temperature'), 'history');
  pub.publish('factory.werk1.sgm-004.telemetry.pressure', new TextEncoder().encode('{"value":4.2}'));
  await pub.flush();
  await until(() => got.some((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure'));
  assert.ok(got.some((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure' && m.meta?.['stream'] === 'FACTORY_TELEMETRY'), 'live');
  await c.close();
  await pub.close();
});

test('no key, or a key that is not one, is "auth"', async () => {
  for (const o of [{}, { accessKey: 'not-a-key' }, { accessKey: key.slice(0, -4) + 'AAAA' }]) {
    const c = createNatsConnector();
    await assert.rejects(c.connect({ url: `ws://${ws}`, ...o }), (e: unknown) => {
      assert.ok(e instanceof ConnectError, String(e));
      assert.equal((e as ConnectError).reason, 'auth', `${JSON.stringify(o).slice(0, 40)}: ${(e as Error).message}`);
      return true;
    });
  }
});

// UX-AK2 (0.2.3): the owner pasted a key next to an old creds file and the file won silently — now it is said, nothing is guessed
test('an access key AND a creds file: a ConnectError that names both, no connection attempt', async () => {
  const c = createNatsConnector();
  await assert.rejects(c.connect({ url: `ws://${ws}`, accessKey: key, credsFile: join(dir, 'feeder.creds') }), (e: unknown) => {
    assert.ok(e instanceof ConnectError, String(e));
    assert.match((e as Error).message, /access key/i);
    assert.match((e as Error).message, /creds file/i);
    return true;
  });
});

// UX-AK2 (0.2.3, 28.10.2026): one Explorer session left its 3 history consumers standing for minutes after the history was read; a
// few restarts and the demo bridge's guard took it for a consumer flood and revoked the owner's key. The history reader leaves none.
test('after the history is read, the connector leaves no consumer behind on the server', async () => {
  const pub = await connect({ servers: tcp, authenticator: credsAuthenticator(readFileSync(join(dir, 'feeder.creds'))) });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BUSINESS', subjects: ['business.>'] }).catch(() => undefined);
  for (let i = 0; i < 5; i++) await pub.jetstream().publish(`business.erp.order.${i}`, new TextEncoder().encode('{}'));
  const count = async () => { let n = 0; for (const s of ['FACTORY_TELEMETRY', 'BUSINESS']) n += (await jsm.streams.info(s)).state.consumer_count; return n; };
  assert.equal(await count(), 0, 'none before');
  const c = createNatsConnector();
  await c.connect({ url: `ws://${ws}`, accessKey: key });
  await c.subscribeAll(() => undefined);
  await wait(1500);
  assert.equal(await count(), 0, 'none left once subscribeAll has read the history');
  await c.close();
  await pub.close();
});
