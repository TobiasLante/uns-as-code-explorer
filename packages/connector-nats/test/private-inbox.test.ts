// A visitor's key reads its own answers only: the broker binds the inbox right to the key ({{subject()}} in the signing key's role) and
// gives no right to ">" as a whole. The connector asks under the key's own inbox and, without the whole broker, listens to the streams.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket as WsShim } from 'ws';
import { connect } from '@nats-io/transport-node';
import { credsAuthenticator, jwtAuthenticator, wsconnect } from '@nats-io/nats-core';
import { jetstream, jetstreamManager } from '@nats-io/jetstream';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';
import { natsReady } from './nats-ready.ts';

(globalThis as { WebSocket?: unknown }).WebSocket ??= WsShim;
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 8000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }
const enc = (s: string) => new TextEncoder().encode(s);

const NSC = `set -e
export NSC_HOME=/w/nsc NKEYS_PATH=/w/nsc/keys HOME=/w/nsc
nsc env -s /w/nsc/store >/dev/null 2>&1
nsc add operator --name T_OP --sys >/dev/null 2>&1
nsc add account --name DEMO >/dev/null 2>&1
nsc edit account --name DEMO --js-disk-storage 64M --js-mem-storage 16M --js-streams 5 --js-consumer 100 >/dev/null 2>&1
nsc edit signing-key --account DEMO --sk generate --role visitor --bearer --conn-type WEBSOCKET \\
  --allow-sub 'factory.>,_INBOX.{{subject()}}.>' \\
  --allow-pub 'unsac.query.window,$JS.API.INFO,$JS.API.STREAM.INFO.*,$JS.API.STREAM.NAMES,$JS.API.STREAM.LIST,$JS.API.CONSUMER.CREATE.>,$JS.API.CONSUMER.INFO.>,$JS.API.CONSUMER.MSG.NEXT.>,$JS.API.CONSUMER.DELETE.>,$JS.API.DIRECT.GET.>' > /w/sk.log 2>&1
nsc add user --account DEMO --name feeder >/dev/null 2>&1
for u in a b; do nsc add user --account DEMO --name $u -K visitor >> /w/sk.log 2>&1; nsc generate creds --account DEMO --name $u | sed -n 2p > /w/$u.key; done
nsc generate creds --account DEMO --name feeder > /w/feeder.creds
nsc generate config --mem-resolver --config-file /w/resolver.conf --force >/dev/null 2>&1
chmod -R a+rX /w
`;
let dir = '', id = '', tcp = '', ws = '';
const keyOf = (u: string) => readFileSync(join(dir, `${u}.key`), 'utf8').trim();
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-inbox-'));
  chmodSync(dir, 0o777);
  sh('docker', ['run', '--rm', '--memory', '256m', '-u', `${process.getuid!()}:${process.getgid!()}`, '-v', `${dir}:/w`, 'natsio/nats-box:0.14.5', 'sh', '-c', NSC]);
  writeFileSync(join(dir, 'nats.conf'), 'listen: 0.0.0.0:4222\njetstream { store_dir: /tmp/js }\nwebsocket { port: 8080, no_tls: true }\ninclude resolver.conf\n');
  chmodSync(join(dir, 'nats.conf'), 0o644);
  id = sh('docker', ['run', '-d', '--rm', '--memory', '256m', '-p', '127.0.0.1::4222', '-p', '127.0.0.1::8080', '-v', `${dir}:/c:ro`, 'nats:2.10-alpine', '-c', '/c/nats.conf']);
  const port = async (p: string) => { for (let i = 0; ; i++) { try { return sh('docker', ['port', id, p]).split('\n')[0]!.split(':').at(-1)!; } catch (e) { if (i > 50) throw e; await wait(100); } } };
  tcp = `127.0.0.1:${await port('4222')}`; ws = `ws://127.0.0.1:${await port('8080')}`;
  await natsReady(id);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } rmSync(dir, { recursive: true, force: true }); });

test('history, live values and queries work with the key\'s own inbox; another key reads none of its answers', async () => {
  const pub = await connect({ servers: tcp, authenticator: credsAuthenticator(readFileSync(join(dir, 'feeder.creds'))) });
  await (await jetstreamManager(pub)).streams.add({ name: 'FACTORY_TELEMETRY', subjects: ['factory.*.*.telemetry.>'], allow_direct: true });
  await jetstream(pub).publish('factory.werk1.sgm-004.telemetry.temperature', enc('{"value":72.3}'));
  pub.subscribe('unsac.query.window', { callback: (_e, m) => { m.respond(enc('{"complete":true}')); } });
  await pub.flush();

  // the other visitor tries every way to read foreign answers
  const other = await wsconnect({ servers: ws, authenticator: jwtAuthenticator(keyOf('b')), reconnect: false });
  let foreign = 0;
  for (const s of ['>', '_INBOX.>', '_INBOX.*.*', '_INBOX.*.>', '*.*.*']) other.subscribe(s, { callback: (e, m) => { if (!e && m.subject.startsWith('_INBOX.')) foreign++; } });
  await other.flush();

  const c = createNatsConnector();
  await c.connect({ url: ws, accessKey: keyOf('a') });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  assert.deepEqual(c.info().streams.map((s) => s.name), ['FACTORY_TELEMETRY'], 'the stream list is answered');
  await until(() => got.some((m) => m.meta?.['history'] === 'true'));
  assert.ok(got.some((m) => m.meta?.['history'] === 'true' && m.topic === 'factory.werk1.sgm-004.telemetry.temperature'), 'history');
  pub.publish('factory.werk1.sgm-004.telemetry.pressure', enc('{"value":4.2}'));
  await pub.flush();
  await until(() => got.some((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure'));
  assert.equal(got.filter((m) => m.topic === 'factory.werk1.sgm-004.telemetry.pressure' && m.meta?.['history'] !== 'true').length, 1, 'live, once');
  assert.deepEqual(await c.queryWindow!({ from: 0 }), { complete: true }, 'a query is answered');
  await other.flush();
  assert.equal(foreign, 0, 'the other key saw answers that are not its own');
  await other.close(); await c.close(); await pub.close();
});
