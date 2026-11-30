// 0.2.0 L1 oracle (owner 28.10.2026: "NATS liefert aber keine messages"): the hub cut the Explorer as a Slow Consumer (18 MB of history,
// 10 s write deadline) and, with reconnect off, the Explorer stayed silent. (1) A slow onMessage never starves the socket: a burst the
// connector cannot handle at once stays connected, every message arrives. (2) The connector reconnects after the broker went away and
// says so: info().link is open → reconnecting → open, and the live subscription delivers again.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'nats';
import { createNatsConnector } from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 10000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }
const containers: string[] = [];
let dir = '';

async function server(name: string, port = 0): Promise<string> {
  const id = sh('docker', ['run', '-d', '--name', name, '-p', `127.0.0.1:${port || ''}:4222`, '-v', `${dir}:/c:ro`, IMAGE, '-c', '/c/nats.conf']);
  containers.push(name);
  const p = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  const logs = () => { const r = spawnSync('docker', ['logs', id], { encoding: 'utf8' }); return r.stdout + r.stderr; };
  for (let i = 0; i < 80 && !logs().includes('Server is ready'); i++) await wait(100);
  return `127.0.0.1:${p}`;
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-nats-link-'));
  // a short write deadline (the hub: 10 s), the default max_pending (64 MB)
  writeFileSync(join(dir, 'nats.conf'), 'write_deadline: "2s"\n');
});
after(() => {
  for (const c of containers) { try { sh('docker', ['rm', '-f', c]); } catch { /* gone */ } }
  rmSync(dir, { recursive: true, force: true });
});

test('a slow onMessage does not get the connector cut as a slow consumer: 6,000 × 4 KB, 3 ms each, all arrive, link stays open', async () => {
  const addr = await server(`ux-link-slow-${process.pid}`);
  const c = createNatsConnector();
  await c.connect({ url: `nats://${addr}` });
  let got = 0;
  await c.subscribeAll(() => { got++; const t = Date.now(); while (Date.now() - t < 3) { /* the renderer is busy */ } });
  const pub = await connect({ servers: addr });
  const body = new Uint8Array(4096).fill(65);
  for (let i = 0; i < 6000; i++) pub.publish(`plant.line.m${i % 50}.v`, body);
  await pub.flush();
  await until(() => got >= 6000, 60000);
  assert.equal(got, 6000, 'every message of the burst arrives');
  assert.equal(c.info().link?.state, 'open', 'the broker did not cut the connector');
  await pub.close();
  await c.close();
});

test('the broker goes away and comes back: link open → reconnecting → open, live messages arrive again', async () => {
  const name = `ux-link-back-${process.pid}`;
  const addr = await server(name);
  const port = Number(addr.split(':')[1]);
  const c = createNatsConnector();
  await c.connect({ url: `nats://${addr}` });
  const topics: string[] = [];
  await c.subscribeAll((m) => topics.push(m.topic));
  assert.equal(c.info().link?.state, 'open');
  sh('docker', ['rm', '-f', name]);
  await until(() => c.info().link?.state === 'reconnecting');
  assert.equal(c.info().link?.state, 'reconnecting', 'says it is reconnecting');
  assert.ok((c.info().link?.reason ?? '').length > 0, 'names why');
  await server(name, port);
  await until(() => c.info().link?.state === 'open', 20000);
  assert.equal(c.info().link?.state, 'open', 'back');
  const pub = await connect({ servers: addr });
  pub.publish('plant.after.restart', new TextEncoder().encode('{"v":1}'));
  await pub.flush();
  await until(() => topics.includes('plant.after.restart'));
  assert.ok(topics.includes('plant.after.restart'), 'the live subscription delivers after the reconnect');
  await pub.close();
  await c.close();
  assert.equal(c.info().link?.state, 'closed', 'closed after close()');
});
