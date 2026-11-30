// 0.2.21 F18 "read by the pointer index" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass. Owner 19./20.11.2026:
// „Das 20.000-Limit beim Laden … oberste Priorität“ · index: „will ich“. UNSaC 0.7.5 (opt-81) writes stream UNS_INDEX, subjects
// index.<target class>.<token(target key)>.<record class>.<token(sourceId)>.<token(record key)>, max 1 per subject, payload
// { subject, seq, at } of the business record (form fixed 19.11.).
//   I1 the scan and the live subscription never hand on index.* — pointers are no topics of the plant
//   I2 readIndex(filter) gives the pointers under the filter (all of them, not cut at the history limit)
//   I3 readLast(the pointers' subjects) hands on exactly those business records
//   I4 no index stream → readIndex says so (undefined)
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

test('I4 no index stream: readIndex says so', async () => {
  const pub = await connect({ servers: url });
  await (await pub.jetstreamManager()).streams.add({ name: 'BIZ0', subjects: ['zzz.>'] });
  const c = createNatsConnector({ historyLimit: 100 });
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll(() => undefined);
    for (let i = 0; i < 100 && c.info().scan?.state !== 'done'; i++) await wait(100);
    assert.equal(await c.readIndex!('index.ProductionOrder.X.>'), undefined);
  } finally { await c.close(); await pub.close(); }
});

test('I1 I2 I3 pointers, never topics; the records they point to', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BUSINESS', subjects: ['business.>'], allow_direct: true });
  await jsm.streams.add({ name: 'UNS_INDEX', subjects: ['index.>'], max_msgs_per_subject: 1, allow_direct: true });
  const js = pub.jetstream();
  const O = 'CO-1';
  const recs: string[] = [];
  for (let i = 0; i < 250; i++) {
    const subject = `business.factory.werk1.BdeConfirmation.erp-bde.created.BDE-${i}`;
    const ack = await js.publish(subject, enc(JSON.stringify({ id: `BDE-${i}`, data: { production_order_no: i < 230 ? O : 'CO-2' } })));
    if (i < 230) { recs.push(subject); await js.publish(`index.ProductionOrder.${O}.BdeConfirmation.erp-bde.BDE-${i}`, enc(JSON.stringify({ subject, seq: ack.seq, at: '2026-11-20T00:00:00Z' }))); }
  }
  const c = createNatsConnector({ historyLimit: 100 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    await js.publish(`index.ProductionOrder.${O}.BdeConfirmation.erp-bde.BDE-live`, enc('{"subject":"business.x","seq":1,"at":"x"}'));
    await wait(500);
    assert.ok(!got.some((m) => m.topic.startsWith('index.')), 'no pointer is a topic');
    const ps = await c.readIndex!(`index.ProductionOrder.${O}.>`);
    assert.ok(ps !== undefined);
    const subs = new Set(ps!.map((p) => p.subject));
    for (const s of recs) assert.ok(subs.has(s), s);
    assert.ok(ps!.length >= 230, `all pointers, not cut at the history limit: ${ps!.length}`);
    got.length = 0;
    await c.readLast!(recs);
    const topics = new Set(got.map((m) => m.topic));
    assert.equal(topics.size, 230);
  } finally { await c.close(); await pub.close(); }
});
