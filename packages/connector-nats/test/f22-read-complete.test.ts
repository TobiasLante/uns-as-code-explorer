// 0.2.22 D (opt-b3, 20.11.2026) — written right after the code (same commit), checked red against the old read; never edit it to make it pass. Run 5 (six-run5/morning-plant-pulse.md): the
// morning report compared today with a PART of yesterday — the bridge cannot tell a whole window from one a limit or the deadline cut.
//   C1 readNewest(filter, { from }) says complete: true when it read the window to its end
//   C2 complete: false when the window limit stopped it
//   C3 without from: no complete field (the newest-share read is not a window)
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

test('C1 C2 C3 a window read says whether it got to the end', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 5, allow_direct: true });
  const js = pub.jetstream();
  const t = Date.now();
  await wait(200);
  for (let i = 0; i < 150; i += 50) await Promise.all(Array.from({ length: 50 }, (_, k) => js.publish(`biz.erp.order.created.O-${i + k}`, enc('{}'))));
  const whole = createNatsConnector({ windowLimit: 1000 });
  const cut = createNatsConnector({ windowLimit: 100 });
  try {
    for (const c of [whole, cut]) { await c.connect({ url: `nats://${url}` }); await c.subscribeAll(() => undefined); for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100); }
    assert.equal((await whole.readNewest!('biz.erp.order.*.*', { from: t }))?.complete, true);
    assert.equal((await cut.readNewest!('biz.erp.order.*.*', { from: t }))?.complete, false);
    assert.equal((await whole.readNewest!('biz.erp.order.*.*'))?.complete, undefined);
  } finally { await whole.close(); await cut.close(); await pub.close(); }
});
