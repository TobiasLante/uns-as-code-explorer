// 0.2.19 F5 (18.11.2026): readNewest reads one subject filter, the NEWEST first. On the public demo broker BUSINESS holds 1.94 M records; a
// LastPerSubject drain cut at the history limit gives the oldest records of a kind, and an order asked about today is not among them.
// Here: 600 orders (one subject each, up to 5 versions per subject), the limit 100 — readNewest says 600 held, reads the newest (the last
// orders and an old order updated last), never the first ones; a small filter is read whole; an unsafe filter is never sent; no consumer is
// left on the stream. Real NATS in Docker.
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

test('readNewest: a filter over the limit gives its newest records, a small one whole, an unsafe one nothing; no consumer stays', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  await js.publish('biz.erp.article.created.A-1', enc('{"data":{"article_no":"A-1"}}'));
  for (let i = 0; i < 600; i += 100) {
    await Promise.all(Array.from({ length: 100 }, (_, k) => js.publish(`biz.erp.order.created.O-${String(i + k).padStart(4, '0')}`, enc(`{"data":{"n":${i + k}}}`))));
    // other kinds in between: the order's newest messages are not the stream's last sequences
    await Promise.all(Array.from({ length: 50 }, (_, k) => js.publish(`biz.wms.quant.created.Q-${i + k}`, enc('{"data":{}}'))));
  }
  await js.publish('biz.erp.order.created.O-0003', enc('{"data":{"n":3,"v":2}}'));   // an old order, changed last
  const c = createNatsConnector({ historyLimit: 100 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    got.length = 0;

    const r = await c.readNewest!('biz.erp.order.*.*');
    assert.equal(r?.subjects, 600);
    const topics = new Set(got.map((m) => m.topic));
    assert.equal(r?.read, topics.size);
    assert.ok(r!.read >= 90 && r!.read <= 100, `read ${r?.read}`);
    assert.ok(topics.has('biz.erp.order.created.O-0599'), 'the newest order');
    assert.ok(topics.has('biz.erp.order.created.O-0003'), 'the old order changed last');
    assert.ok(!topics.has('biz.erp.order.created.O-0000') && !topics.has('biz.erp.order.created.O-0100'), 'never the oldest');
    assert.deepEqual([got[0]!.meta?.['stream'], got[0]!.meta?.['history']], ['BIZ', 'true']);
    assert.ok(got.every((m) => m.topic.startsWith('biz.erp.order.')));

    got.length = 0;
    assert.deepEqual(await c.readNewest!('biz.erp.article.*.*'), { subjects: 1, read: 1 });
    assert.deepEqual(got.map((m) => m.topic), ['biz.erp.article.created.A-1']);
    assert.deepEqual(await c.readNewest!('biz.erp.customer.*.*'), { subjects: 0, read: 0 });
    assert.deepEqual(await c.readNewest!('biz.erp.order.*.*\r\nPUB x 1'), { subjects: 0, read: 0 });

    const left: string[] = [];
    for await (const ci of jsm.consumers.list('BIZ')) left.push(ci.name);
    assert.deepEqual(left, [], 'every consumer removed');
  } finally { await c.close(); await pub.close(); }
});
