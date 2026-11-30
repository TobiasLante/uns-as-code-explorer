// UX-P13C oracle: a stream with more subjects than the history limit gives each kind of record (its subject without the last
// token) a fair share of the limit — its newest messages — instead of the newest messages of the whole stream, where one busy
// source pushes every other out (on the hub: 20 000 quants and inspection lots, no production order). Real NATS in Docker.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect, DeliverPolicy } from 'nats';
import type { JetStreamManager } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const containers: string[] = [];
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
after(() => { for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } } });
const enc = (s: string) => new TextEncoder().encode(s);

// every message of a stream in sequence order, read by the test itself
async function all(jsm: JetStreamManager, js: ReturnType<Awaited<ReturnType<typeof connect>>['jetstream']>, stream: string) {
  const last = (await jsm.streams.info(stream)).state.last_seq;
  const c = await js.consumers.get(stream, { deliver_policy: DeliverPolicy.StartSequence, opt_start_seq: 1 });
  const it = await c.consume();
  const out: { seq: number; subject: string; data: string; time: number }[] = [];
  for await (const m of it) { out.push({ seq: m.seq, subject: m.subject, data: Buffer.from(m.data).toString(), time: Math.floor(m.info.timestampNanos / 1e6) }); if (m.seq >= last) break; }
  await it.close();
  return out;
}

test('limit 60 over three kinds: the newest 20 of each kind; a kind with few subjects gives the last of each; small streams as before', async () => {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', IMAGE, '-js']);
  containers.push(id);
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  const url = `127.0.0.1:${port}`;
  const pub = await connect({ servers: url });
  const js = pub.jetstream();
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'] });
  await jsm.streams.add({ name: 'SMALL', subjects: ['small.>'] });
  // the old kind first (orders), then the busy kind (quants) — the newest 60 of the stream would hold no order at all
  for (let i = 0; i < 40; i++) await js.publish(`biz.erp.order.created.O${i}`, enc(`{"order":${i}}`));
  for (let i = 0; i < 10; i++) await js.publish(`biz.erp.order.updated.O${i}`, enc(`{"order":${i},"v":1}`));
  for (let i = 0; i < 10; i++) await js.publish(`biz.erp.order.updated.O${i}`, enc(`{"order":${i},"v":2}`));
  for (let i = 0; i < 120; i++) await js.publish(`biz.wms.quant.created.Q${i}`, enc(`{"quant":${i}}`));
  for (let i = 0; i < 3; i++) await js.publish(`small.s${i}`, enc(`{"small":${i}}`));
  for (let i = 0; i < 3; i++) await js.publish(`small.s${i}`, enc(`{"small":${i},"v":2}`));
  const biz = await all(jsm, js, 'BIZ');
  const kind = (s: string) => s.slice(0, s.lastIndexOf('.'));
  const kinds = [...new Set(biz.map((m) => kind(m.subject)))];
  assert.equal(kinds.length, 3);
  assert.equal(new Set(biz.map((m) => m.subject)).size, 170, 'more subjects than the limit 60');
  const share = Math.floor(60 / kinds.length);
  const want: string[] = [];
  for (const k of kinds) {
    const mine = biz.filter((m) => kind(m.subject) === k);
    const subjects = new Set(mine.map((m) => m.subject));
    // up to share subjects: the last message of each; more: the newest share messages of that kind
    const pick = subjects.size <= share ? [...subjects].map((s) => mine.filter((m) => m.subject === s).at(-1)!) : mine.slice(-share);
    for (const m of pick) want.push(`BIZ ${m.subject} ${m.data} ${m.time}`);
  }
  for (const s of ['small.s0', 'small.s1', 'small.s2']) {
    const m = (await all(jsm, js, 'SMALL')).filter((x) => x.subject === s).at(-1)!;
    want.push(`SMALL ${m.subject} ${m.data} ${m.time}`);
  }
  assert.ok(want.some((w) => w.includes('order.created')) && want.filter((w) => w.includes('order.updated')).length === 10, 'orders are in, the updated kind with its last version each');
  assert.ok(want.some((w) => w.includes('"v":2')) && !want.some((w) => w.includes('order.updated') && w.includes('"v":1')));

  const c = createNatsConnector({ historyLimit: 60 });
  await c.connect({ url: `nats://${url}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  const key = (m: Message) => `${m.meta?.['stream']} ${m.topic} ${Buffer.from(m.payload).toString()}`;
  const gotKeys = got.map(key).sort();
  assert.deepEqual(gotKeys, want.map((w) => w.split(' ').slice(0, 3).join(' ')).sort());
  for (const m of got) {
    assert.equal(m.meta?.['history'], 'true', m.topic);
    const w = want.find((x) => x.startsWith(key(m) + ' '))!;
    assert.ok(Math.abs(m.receivedAt - Number(w.split(' ').at(-1))) <= 1, `${m.topic}: the stored time`);
  }
  // UX-P13E: the kinds read only in part, with the share and how many subjects the stream holds; small kinds and streams are not listed
  const sub = (k: string) => new Set(biz.filter((b) => kind(b.subject) === k).map((b) => b.subject)).size;
  assert.deepEqual(c.info().partial, kinds.filter((k) => sub(k) > share).map((k) => ({ stream: 'BIZ', kind: k, read: share, subjects: sub(k) })));
  assert.deepEqual(c.info().partial!.map((x) => [x.kind, x.subjects]), [['biz.erp.order.created', 40], ['biz.wms.quant.created', 120]]);
  // per kind, in the order the stream holds them
  for (const k of kinds) {
    const seqOf = (m: Message) => biz.find((b) => b.subject === m.topic && b.data === Buffer.from(m.payload).toString())!.seq;
    const mine = got.filter((m) => m.meta?.['stream'] === 'BIZ' && kind(m.topic) === k).map(seqOf);
    assert.deepEqual(mine, [...mine].sort((a, b) => a - b), `${k}: stream order`);
  }
  await c.close();
  await pub.close();
});
