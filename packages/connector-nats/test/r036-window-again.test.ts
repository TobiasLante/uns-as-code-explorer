// 0.3.6 (QA journey v0.3.5, morning report): "0 records read from 1 system — not read to the end": one request the broker did not answer in
// time ended the read of the report's period.
//   W1 the first request that opens the window is never answered: the read is taken up again and brings every message, complete
//   W2 an empty window ends at once, complete
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, connect as tcp, type AddressInfo } from 'node:net';
import { connect } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';
import { natsReady } from './nats-ready.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let id = '', port = 0;
before(async () => {
  id = sh('docker', ['run', '-d', '--rm', '--memory', '512m', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  for (let i = 0; ; i++) { try { port = Number(sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)); break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  await natsReady(id);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });

test('W1 W2 a window is read again after an unanswered request', async () => {
  const pub = await connect({ servers: `127.0.0.1:${port}` });
  await (await pub.jetstreamManager()).streams.add({ name: 'BIZ', subjects: ['biz.>'] });
  const js = pub.jetstream();
  for (let i = 0; i < 300; i++) await js.publish(`biz.erp.order.created.O-${i}`, new TextEncoder().encode('{}'));
  let drop = false, dropped = 0;
  const proxy = createServer((c) => {
    const up = tcp(port, '127.0.0.1');
    // one frame per write of the client library: a CREATE that opens a window by time is swallowed once
    c.on('data', (b) => { if (drop && b.includes('CONSUMER.') && b.includes('by_start_time')) { drop = false; dropped++; return; } up.write(b); });
    up.on('data', (b) => c.write(b));
    for (const [x, y] of [[c, up], [up, c]] as const) { x.on('error', () => y.destroy()); x.on('close', () => y.destroy()); }
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', () => r()));
  const c = createNatsConnector({});
  try {
    await c.connect({ url: `nats://127.0.0.1:${(proxy.address() as AddressInfo).port}` });
    await c.subscribeAll(() => undefined);
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    const got: Message[] = [];
    drop = true;
    const r = await c.readNewest!('biz.erp.order.*.*', { from: Date.now() - 3600_000, deliver: (m) => got.push(m) });
    assert.equal(dropped, 1, 'one request swallowed');
    assert.equal(r?.complete, true);
    assert.equal(new Set(got.map((m) => m.topic)).size, 300);
    const t0 = Date.now();
    const none = await c.readNewest!('biz.erp.order.*.*', { from: Date.now() + 3600_000, deliver: () => assert.fail('nothing is there') });
    assert.ok(none?.complete === true && none.read === 0 && Date.now() - t0 < 3000, JSON.stringify({ none, ms: Date.now() - t0 }));
  } finally { await c.close(); await pub.close(); proxy.close(); }
});
