// 0.2.6 UX-BF2 oracle (owner 29.10.2026, "B"): on the demo broker the Explorer read NO history at all — for a stream with more subjects
// than the limit it asked for the whole subject list (BUSINESS: 689 000 subjects, pages of ~13 MB), the broker cut the connection at its
// 8 MB pending limit, and the streams after it were lost with it. The kinds now come from a sample of the stream (direct get), every kind
// still gets its fair share of its newest messages (UX-P13C), and a reader with the demo listener's rights (no STREAM.MSG.GET) gets it.
// Here: a broker with a 64 KB pending limit, a subject list of ~150 KB, the listener's permissions. Real NATS in Docker.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = (s: string) => new TextEncoder().encode(s);

const CONF = `
listen: 0.0.0.0:4222
max_pending: 65536
max_payload: 32768
jetstream { store_dir: /tmp/js }
accounts {
  DEMO: {
    jetstream: { max_file: 64MB, max_memory: 16MB, max_consumers: 100 }
    users: [
      { user: listener, password: listenpw, permissions: {
          publish: { allow: ["$JS.API.INFO", "$JS.API.STREAM.INFO.*", "$JS.API.STREAM.NAMES", "$JS.API.STREAM.LIST",
                             "$JS.API.CONSUMER.CREATE.>", "$JS.API.CONSUMER.INFO.>", "$JS.API.CONSUMER.MSG.NEXT.>",
                             "$JS.API.CONSUMER.DELETE.>", "$JS.API.DIRECT.GET.>"] }
          subscribe: { allow: [">"], deny: ["$JS.>", "$SYS.>"] } } }
      { user: feeder, password: feedpw }
    ]
  }
}
`;

let dir = '', id = '', url = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-bf2-'));
  writeFileSync(join(dir, 'nats.conf'), CONF);
  chmodSync(join(dir, 'nats.conf'), 0o644);
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', '-v', `${dir}:/c:ro`, 'nats:2.10-alpine', '-c', '/c/nats.conf']);
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
});
after(() => {
  try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
});

test('a stream whose subject list is bigger than the pending limit: every kind gets about its share of its newest values, the small stream all, the link stays open', async () => {
  const pub = await connect({ servers: url, user: 'feeder', pass: 'feedpw' });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 1, allow_direct: true });
  await jsm.streams.add({ name: 'SMALL', subjects: ['small.>'], allow_direct: true });
  const js = pub.jetstream();
  const pad = 'x'.repeat(20);
  // the orders first (old), then quants and inspection lots — the newest 300 of the stream would hold no order
  for (let i = 0; i < 500; i++) await js.publish(`biz.erp.order.created.O-${pad}-${i}`, enc(`{"order":${i}}`));
  for (let i = 0; i < 2400; i++) {
    await js.publish(`biz.wms.quant.created.Q-${pad}-${i}`, enc(`{"quant":${i}}`));
    if (i % 8 === 0) await js.publish(`biz.qms.lot.rejected.L-${pad}-${i}`, enc(`{"lot":${i}}`));
  }
  for (let i = 0; i < 5; i++) await js.publish(`small.s${i}`, enc(`{"small":${i}}`));
  assert.ok((await jsm.streams.info('BIZ')).state.num_subjects! > 3000, 'a subject list of ~150 KB, above the 64 KB pending limit');

  const c = createNatsConnector({ historyLimit: 300 });
  await c.connect({ url: `nats://${url}`, user: 'listener', password: 'listenpw' });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  const hist = got.filter((m) => m.meta?.['history'] === 'true');
  const kind = (t: string) => t.slice(0, t.lastIndexOf('.'));
  const per = (k: string) => hist.filter((m) => kind(m.topic) === k);

  assert.equal(per('small').length, 5, 'the small stream: every subject');
  for (const [k, newest] of [['biz.erp.order.created', 499], ['biz.wms.quant.created', 2399], ['biz.qms.lot.rejected', 2392]] as const) {
    const mine = per(k);
    assert.ok(mine.length >= 60 && mine.length <= 140, `${k}: about its share of 100, got ${mine.length}`);
    assert.ok(mine.some((m) => m.topic.endsWith(`-${newest}`)), `${k}: its newest value is in`);
  }
  assert.ok(hist.filter((m) => m.meta?.['stream'] === 'BIZ').length <= 400, 'about the limit, not the whole stream');
  const partial = c.info().partial ?? [];
  assert.deepEqual(partial.map((p) => p.kind).sort(), ['biz.erp.order.created', 'biz.qms.lot.rejected', 'biz.wms.quant.created']);
  assert.equal(partial.find((p) => p.kind === 'biz.wms.quant.created')?.subjects, 2400, 'the subjects of a kind are counted, not guessed');
  assert.equal(c.info().link?.state ?? 'open', 'open', 'the broker did not cut the connection');
  await c.close();
  await pub.close();
});

// the same day: on the demo only 39 of the 93 telemetry subjects came — the reader stopped at the stream's last sequence from the
// stream list, and on a busy stream the last value of most subjects is already behind it by the time the reader starts
test('a busy stream (values keep coming while the history is read): the last value of every subject arrives', async () => {
  const pub = await connect({ servers: url, user: 'feeder', pass: 'feedpw' });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'FAST', subjects: ['fast.>'], allow_direct: true });
  const js = pub.jetstream();
  for (let i = 0; i < 60; i++) await js.publish(`fast.m${i}.value`, enc(`{"i":${i}}`));
  let busy = true;
  const feeding = (async () => { for (let n = 0; busy; n++) { pub.publish(`fast.m${n % 60}.value`, enc(`{"n":${n}}`)); if (n % 20 === 0) await wait(1); } })();
  await wait(300);
  const c = createNatsConnector({ historyLimit: 300 });
  await c.connect({ url: `nats://${url}`, user: 'listener', password: 'listenpw' });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  busy = false; await feeding;
  const subjects = new Set(got.filter((m) => m.meta?.['history'] === 'true' && m.meta?.['stream'] === 'FAST').map((m) => m.topic));
  assert.equal(subjects.size, 60, `every subject of the busy stream, got ${subjects.size}`);
  await c.close();
  await pub.close();
});
