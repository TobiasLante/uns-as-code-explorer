// 0.2.23-rc1 (own morning run 24.11.2026 on PROD) — written before the code, checked red against the old read; never edit it to make it pass.
// The report's period was read forward from its start and stopped at the newest-read time (60 s): the night shift, at the end of the period,
// came with 1,037 of its 10,719 confirmations.
//   W1 a time window is read to its end even when the newest-read time is shorter than the read
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = (s: string) => new TextEncoder().encode(s);
let id = '', url = '';
before(async () => {
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });

test('W1 the newest-read time does not cut a time window', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  const t = Date.now();
  await wait(200);
  for (let i = 0; i < 3000; i += 100) await Promise.all(Array.from({ length: 100 }, (_, k) => js.publish(`biz.erp.confirmation.created.C-${i + k}`, enc('{}'))));
  const c = createNatsConnector({ windowLimit: 10000, readNewestMs: 1 });
  try {
    await c.connect({ url: `nats://${url}` }); await c.subscribeAll(() => undefined);
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    const r = await c.readNewest!('biz.erp.confirmation.*.*', { from: t });
    assert.equal(r?.read, 3000);
    assert.equal(r?.complete, true);
  } finally { await c.close(); await pub.close(); }
});

// W2 (0.2.23-rc1, own six-question run: out of memory — each period read stayed in the session): with deliver, what is read goes there
// and not to the subscriber
test('W2 a window read with deliver hands nothing to the subscriber', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ2', subjects: ['biz2.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  const t = Date.now();
  await wait(200);
  await Promise.all(Array.from({ length: 200 }, (_, k) => js.publish(`biz2.erp.confirmation.created.C-${k}`, enc('{}'))));
  const c = createNatsConnector({ windowLimit: 10000 });
  let toSubscriber = 0, toDeliver = 0;
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll((m: Message) => { if (m.topic.startsWith('biz2.') && m.meta?.history === 'true' && Date.now() > t) toSubscriber++; });
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    const before = toSubscriber;
    const r = await c.readNewest!('biz2.erp.confirmation.*.*', { from: t, deliver: () => { toDeliver++; } });
    assert.equal(r?.complete, true);
    assert.equal(toDeliver, 200);
    assert.equal(toSubscriber, before, 'nothing to the subscriber');
  } finally { await c.close(); await pub.close(); }
});

// W3 (0.2.23-rc1, own morning run: "200,000 records read — not read to the end"): a window handed to deliver is not cut at the window limit
test('W3 a delivered window is not cut at the window limit', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ3', subjects: ['biz3.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  const t = Date.now();
  await wait(200);
  await Promise.all(Array.from({ length: 300 }, (_, k) => js.publish(`biz3.erp.confirmation.created.C-${k}`, enc('{}'))));
  const c = createNatsConnector({ windowLimit: 100 });
  let n = 0;
  try {
    await c.connect({ url: `nats://${url}` }); await c.subscribeAll(() => undefined);
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    const r = await c.readNewest!('biz3.erp.confirmation.*.*', { from: t, deliver: () => { n++; } });
    assert.equal(n, 300);
    assert.equal(r?.complete, true);
  } finally { await c.close(); await pub.close(); }
});
