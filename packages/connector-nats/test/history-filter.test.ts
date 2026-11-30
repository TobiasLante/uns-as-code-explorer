// UX-G2 oracle (0.2.13, owner 11.11.2026: check Gaps): the scan finds the kinds of a big stream from a sample (2,000 direct gets spread over
// the stream). A small kind — the articles, a few hundred master records among 700k on the demo's BUSINESS — can fall between the sample
// points: it is never read, the Explorer says "sends nothing" and Follow has no articles. readFilter(filter) reads what the streams hold
// under a subject filter (the last value per subject) through the same onMessage, and says how many subjects it found.
// Here the two articles sit at sequences 2 and 3 — between the sample points 1, 5, 9, … of an 8,003-message stream. Real NATS in Docker.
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

test('a small kind between the sample points: the scan misses it, readFilter reads it; a filter with nothing says 0', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 1, allow_direct: true });
  const js = pub.jetstream();
  await js.publish('biz.wms.quant.created.Q-first', enc('{"data":{"q":0}}'));
  await js.publish('biz.erp.article.created.A-1', enc('{"data":{"article_no":"A-1"}}'));
  await js.publish('biz.erp.article.created.A-2', enc('{"data":{"article_no":"A-2"}}'));
  for (let i = 0; i < 8000; i += 500) await Promise.all(Array.from({ length: 500 }, (_, k) => js.publish(`biz.wms.quant.created.Q-${i + k}`, enc(`{"data":{"q":${i + k}}}`))));
  const c = createNatsConnector({ historyLimit: 300 });
  try {
  await c.connect({ url: `nats://${url}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
  assert.equal(got.filter((m) => m.topic.startsWith('biz.erp.article.')).length, 0, 'the sample did not hit the articles (the case this is about)');

  const r = await c.readFilter!('biz.erp.article.*.*');
  assert.deepEqual(r, { subjects: 2, read: 2 });
  const arts = got.filter((m) => m.topic.startsWith('biz.erp.article.'));
  assert.deepEqual(arts.map((m) => m.topic).sort(), ['biz.erp.article.created.A-1', 'biz.erp.article.created.A-2']);
  assert.deepEqual([arts[0]!.meta?.['stream'], arts[0]!.meta?.['history']], ['BIZ', 'true']);
  assert.deepEqual(await c.readFilter!('biz.erp.customer.*.*'), { subjects: 0, read: 0 });
  } finally { await c.close(); await pub.close(); }   // a failed step must not leave the connections open (the run would never end)
});
