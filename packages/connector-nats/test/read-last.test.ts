// UX-F2 oracle (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses from the broker). readLast(filters) reads the last
// message of every subject under narrow filters — one record each, e.g. biz.*.w1.*.erp-co.*.CO-1 (a record has one subject per event
// type) — and hands them on like history messages. Measured on the demo broker (NATS 2.10.29): the subjects of a filter from the stream
// info (subjects_filter), then a direct get of the last message per subject — ~40 ms each, a miss ~40 ms. readFilter would create a
// consumer and wait 2 s on a miss; Follow asks for dozens. A stream without direct get is read by the stream's message get.
// A filter matching more subjects than one record has is cut (READ_LAST_MAX per filter): readLast is no way to read a kind.
// Real NATS 2.10 in Docker (the demo's version: no batch get with multi_last before 2.11).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect, headers } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector, READ_LAST_MAX } from '../src/index.ts';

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

test('one record by id: the last message of each of its subjects, fast also when there is none; a stream without direct get too', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 1, allow_direct: true });
  await jsm.streams.add({ name: 'OLD', subjects: ['old.>'], allow_direct: false });
  const js = pub.jetstream();
  const h = headers(); h.set('Uns-Stored-At', '2026-11-10T08:00:00.000Z');
  await js.publish('biz.f.w1.CustomerOrder.erp-co.created.CO-1', enc('{"data":{"order_no":"CO-1","v":1}}'));
  await js.publish('biz.f.w1.CustomerOrder.erp-co.updated.CO-1', enc('{"data":{"order_no":"CO-1","v":2}}'), { headers: h });
  await js.publish('biz.f.w1.CustomerOrder.erp-co.created.CO-2', enc('{"data":{"order_no":"CO-2"}}'));
  for (let i = 0; i < READ_LAST_MAX + 15; i++) await js.publish(`biz.f.w1.Quant.erp-many.created.Q-${i}`, enc('{"data":{}}'));
  await js.publish('old.erp-co.CO-7', enc('{"data":{"order_no":"CO-7","v":1}}'));
  await js.publish('old.erp-co.CO-7', enc('{"data":{"order_no":"CO-7","v":2}}'));
  const c = createNatsConnector();
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    got.length = 0;

    assert.equal(await c.readLast!(['biz.*.w1.*.erp-co.*.CO-1']), 2);
    assert.deepEqual(got.map((m) => m.topic).sort(), ['biz.f.w1.CustomerOrder.erp-co.created.CO-1', 'biz.f.w1.CustomerOrder.erp-co.updated.CO-1']);
    assert.deepEqual([got[0]!.meta?.['stream'], got[0]!.meta?.['history']], ['BIZ', 'true']);
    const upd = got.find((m) => m.topic.includes('.updated.'))!;
    assert.equal(upd.receivedAt, Date.parse('2026-11-10T08:00:00.000Z'), 'the time the hub stored it, as in the scan');
    assert.ok(got.find((m) => m.topic.includes('.created.'))!.receivedAt > Date.now() - 60000, 'else the time the stream stored it');

    got.length = 0;
    const t0 = Date.now();
    assert.equal(await c.readLast!(['biz.*.w1.*.erp-co.*.NO-SUCH', 'biz.*.w1.*.erp-co.*.NOPE']), 0);
    assert.ok(Date.now() - t0 < 1000, `two misses took ${Date.now() - t0} ms (readFilter: 2 s each)`);
    assert.equal(got.length, 0);

    assert.equal(await c.readLast!(['old.erp-co.CO-7', 'biz.*.w1.*.erp-co.*.CO-2']), 2, 'OLD has no direct get: read by the stream\'s message get');
    assert.deepEqual(got.map((m) => [m.topic, m.meta?.['stream'], JSON.parse(new TextDecoder().decode(m.payload)).data.v ?? null]).sort(),
      [['biz.f.w1.CustomerOrder.erp-co.created.CO-2', 'BIZ', null], ['old.erp-co.CO-7', 'OLD', 2]]);

    got.length = 0;
    assert.equal(await c.readLast!(['biz.*.w1.*.erp-many.*.*']), READ_LAST_MAX, 'a filter for a whole kind is cut');
  } finally { await c.close(); await pub.close(); }
});

test('before subscribeAll (no stream list yet) and after close: undefined, nothing handed on', async () => {
  const c = createNatsConnector();
  try {
    await c.connect({ url: `nats://${url}` });
    assert.equal(await c.readLast!(['biz.*.w1.*.erp-co.*.CO-1']), undefined);
  } finally { await c.close(); }
  assert.equal(await c.readLast!(['biz.*.w1.*.erp-co.*.CO-1']), undefined);
});
