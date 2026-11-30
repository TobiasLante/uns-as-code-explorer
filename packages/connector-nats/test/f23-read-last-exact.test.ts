// 0.2.22 L (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass. Live on the demo broker (20.11., order
// INHOUSE-PLN-MTS-V4141300028-202611192039): order_context took 25 s; traced: readLast of 1 000 index subjects ~10 s — per subject a
// STREAM.INFO with that exact subject as filter (~40 ms) and then the direct get (~37 ms), 8 at a time. An exact subject needs no info:
// the info only expands a wildcard filter.
//   L1 readLast of exact subjects sends no STREAM.INFO and hands on the last message of each
//   L2 a wildcard filter still reads every subject under it (the info expands it)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';
import { READ_LAST_MAX } from '../src/nats.ts';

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

test('L1 L2 exact subjects without stream info', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  for (let i = 0; i < 40; i++) { await js.publish(`biz.erp.order.created.O-${i}`, enc('{"v":1}')); await js.publish(`biz.erp.order.created.O-${i}`, enc(`{"v":2,"i":${i}}`)); }
  const c = createNatsConnector({});
  try {
    const got: Message[] = [];
    await c.connect({ url: `nats://${url}` });
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    let infos = 0;
    const spy = pub.subscribe('$JS.API.STREAM.INFO.>', { callback: () => { infos++; } });
    await pub.flush();
    got.length = 0;
    const want = Array.from({ length: 20 }, (_, i) => `biz.erp.order.created.O-${i}`);
    assert.equal(await c.readLast!(want), 20);
    await pub.flush();
    assert.equal(infos, 0, 'no stream info for exact subjects');
    assert.deepEqual(new Set(got.map((m) => m.topic)), new Set(want));
    assert.ok(got.every((m) => new TextDecoder().decode(m.payload).includes('"v":2')), 'the last message of each');
    got.length = 0;
    // oracle fix before green (opt-b3): a wildcard filter is cut at READ_LAST_MAX (UX-F2, one record per filter) — 25 of the 40, read
    // through the info that expands it
    assert.equal(await c.readLast!(['biz.erp.order.created.*']), READ_LAST_MAX);
    spy.unsubscribe();
  } finally { await c.close(); await pub.close(); }
});
