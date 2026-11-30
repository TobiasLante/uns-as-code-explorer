// 0.7.2-j J5c oracle (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass. Real NATS in Docker (as history-filter.test.ts).
// Owner 17.11.2026: an order started on sgm-004, continued three days later on sgm-005 — the plan history must stay ("nein, jetzt in j", "als
// ersteres" = more messages per subject). From 0.7.2-j BUSINESS keeps up to 100 versions per subject (kits: unlimited already). Captain C
// (inventory 17.11.): connector-nats counts MESSAGES where it means records — countFrom / readFilter report "1 of 7 read" (partial) for a record
// with seven versions; and the daily full walk re-sends every unchanged record as `updated` with the same content Nats-Msg-Id.
//   P1 readFilter on a stream with several versions per subject: { subjects: <distinct subjects>, read: <distinct subjects> } — the newest
//      version of each delivered once; no partial for it (info().partial has no entry for the filter)
//   P2 historyOf(subject) → the versions of ONE record subject in stream order: [{ seq, receivedAt, msgId, payload, repeats }] — consecutive
//      versions with the same Nats-Msg-Id (the daily walk's re-send of an unchanged record) are ONE entry, repeats = how many more times it came
//   P3 A→B→A keeps three entries (the same content id, not consecutive: a real change back)
//   P4 TWIN a stream with one message per subject: readFilter exactly as before ({ subjects: 2, read: 2 })
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect, headers as natsHeaders } from 'nats';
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

const J = 'biz.erp.joborder.updated.CO-1';
async function seed(maxPerSubject: number): Promise<void> {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: `BIZ${maxPerSubject}`, subjects: [`b${maxPerSubject}.>`], max_msgs_per_subject: maxPerSubject, allow_direct: true });
  const js = pub.jetstream();
  const put = async (subject: string, machine: string, msgId: string) => {
    const h = natsHeaders(); h.set('Nats-Msg-Id', msgId);   // the content id, as the IT edge sends it
    await js.publish(`b${maxPerSubject}.${subject}`, enc(JSON.stringify({ data: { machine_id: machine } })), { headers: h });
  };
  // the dupe window would drop a same-id re-send; the hub's daily walk comes after the window (1 h) — here: shrink the window to its minimum
  await jsm.streams.update(`BIZ${maxPerSubject}`, { duplicate_window: 100_000_000 });   // 100 ms
  const step = async (s: string, m: string, idv: string) => { await put(s, m, idv); await wait(150); };
  await step(J.slice(4), 'sgm-004', 'erp-job-orders:CO-1:updated:aaaa');   // planned on sgm-004
  await step(J.slice(4), 'sgm-004', 'erp-job-orders:CO-1:updated:aaaa');   // the daily walk: unchanged, sent again
  await step(J.slice(4), 'sgm-004', 'erp-job-orders:CO-1:updated:aaaa');   // and again
  await step(J.slice(4), 'sgm-005', 'erp-job-orders:CO-1:updated:bbbb');   // moved to sgm-005
  await step(J.slice(4), 'sgm-004', 'erp-job-orders:CO-1:updated:aaaa');   // back to sgm-004 (A→B→A)
  await step('erp.joborder.updated.CO-2', 'sgm-006', 'erp-job-orders:CO-2:updated:cccc');
  await step('erp.joborder.updated.CO-2', 'sgm-006', 'erp-job-orders:CO-2:updated:cccc');
  await pub.close();
}

test('P1/P2/P3 several versions per subject: readFilter counts records; historyOf gives the plan history, walk re-sends folded', async () => {
  await seed(100);
  const c = createNatsConnector({ historyLimit: 300 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    got.length = 0;
    assert.deepEqual(await c.readFilter!('b100.erp.joborder.*.*'), { subjects: 2, read: 2 }, 'P1 two records, each read once');
    assert.ok(!(c.info().partial ?? []).some((p: { kind: string }) => p.kind === 'b100.erp.joborder.*.*'), 'P1 no partial for the filter');
    const co1 = got.filter((m) => m.topic === `b100.${J.slice(4)}`).map((m) => JSON.parse(new TextDecoder().decode(m.payload)).data.machine_id);
    assert.deepEqual(co1.at(-1), 'sgm-004', 'P1 the newest version is the last delivered');
    const h = await (c as unknown as { historyOf(s: string): Promise<{ seq: number; msgId: string; payload: Uint8Array; repeats: number }[]> }).historyOf(`b100.${J.slice(4)}`);
    assert.deepEqual(h.map((x) => [JSON.parse(new TextDecoder().decode(x.payload)).data.machine_id, x.msgId, x.repeats]), [
      ['sgm-004', 'erp-job-orders:CO-1:updated:aaaa', 2],
      ['sgm-005', 'erp-job-orders:CO-1:updated:bbbb', 0],
      ['sgm-004', 'erp-job-orders:CO-1:updated:aaaa', 0],
    ], 'P2/P3 planned 004 (+2 walk re-sends folded) → 005 → back to 004');
    assert.ok(h.every((x, i) => i === 0 || x.seq > h[i - 1]!.seq), 'P2 stream order');
  } finally { await c.close(); }
});

test('P4 TWIN one message per subject: readFilter as before', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'ONE', subjects: ['one.>'], max_msgs_per_subject: 1 });
  const js = pub.jetstream();
  await js.publish('one.erp.article.created.A-1', enc('{"data":{}}'));
  await js.publish('one.erp.article.created.A-2', enc('{"data":{}}'));
  await pub.close();
  const c = createNatsConnector({ historyLimit: 300 });
  try {
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll(() => undefined);
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    assert.deepEqual(await c.readFilter!('one.erp.article.*.*'), { subjects: 2, read: 2 });
  } finally { await c.close(); }
});
