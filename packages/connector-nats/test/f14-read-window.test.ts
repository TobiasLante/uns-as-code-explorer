// 0.2.21 F14 (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass. Owner 19.11.2026 (pasted list, "vor dem nächsten
// Lauf"): „Laden: Datensätze nach Auftrag oder Zeitfenster abfragen, nicht ‚die neuesten 20.000'.“ readNewest read the newest `limit`
// messages of a filter — an order from last week was not among them on the demo broker.
//   W1 readNewest(filter, { from }) reads the filter from that time on (JetStream start time), at most the limit — the records of the
//      window, not the newest of the whole stream; without from as before
//   W2 the consumers are removed after use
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

test('W1 W2 a time window, not the newest of the stream', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  const batch = async (from: number, n: number) => { for (let i = from; i < from + n; i += 50) await Promise.all(Array.from({ length: Math.min(50, from + n - i) }, (_, k) => js.publish(`biz.erp.order.created.O-${String(i + k).padStart(4, '0')}`, enc('{"data":{}}')))); };
  await batch(0, 200);          // last week
  await wait(300);
  const t = Date.now();
  await wait(300);
  await batch(200, 60);         // the window
  await wait(300);
  await batch(260, 300);        // newer than the window, more than the limit
  // SPEC CHANGE (opt-b3, 19.11.2026, owner „20.000 von 530.000 ist ja nix“, before green): a window has its own limit (windowLimit, default
  // 200 000), not the history limit — here set to 100 to see the cap
  const c = createNatsConnector({ historyLimit: 100, windowLimit: 100 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    got.length = 0;
    await c.readNewest!('biz.erp.order.*.*', { from: t });
    const ids = new Set(got.map((m) => Number(m.topic.split('-').at(-1))));
    for (let i = 200; i < 260; i++) assert.ok(ids.has(i), `the window's order ${i}`);
    assert.ok(![...ids].some((i) => i < 200), 'nothing before the window');
    assert.ok(ids.size <= 100, `at most the limit: ${ids.size}`);
    got.length = 0;
    await c.readNewest!('biz.erp.order.*.*');
    assert.ok(got.some((m) => m.topic.endsWith('O-0559')) && !got.some((m) => m.topic.endsWith('O-0200')), 'without from: the newest, as before');
    const left: string[] = [];
    for await (const ci of jsm.consumers.list('BIZ')) left.push(ci.name);
    assert.deepEqual(left, []);
  } finally { await c.close(); await pub.close(); }
});
