// SEC-1 oracle (audit 0.2.14 #1, critical): a subject filter built from the model (a convention pattern, a sourceId, a site) reached
// js.consumers.get(stream, { filterSubjects }) — nats.js 2.29 puts the filter into the request subject
// ($JS.API.CONSUMER.CREATE.<stream>.<name>.<filter>) and checks only "not empty"; the protocol line ends at CR/LF, so a filter with
// CR/LF is protocol lines of its own: a PUB to the customer's broker with the user's rights. The connector now checks every subject
// and filter that goes into a request (whitespace, control characters, empty tokens, wildcards only as whole tokens) and skips the
// unsafe one. A second connection subscribed to > watches what the broker gets. Also a subject the broker holds with a control
// character is never put into a request (the scan's kind filter, readLast's direct get). Real NATS 2.10 in Docker.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { connect } from 'nats';
import type { NatsConnection } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector } from '../src/index.ts';

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
// the server logs to stderr: its ready line is there, not in stdout
const logs = (id: string) => { const r = spawnSync('docker', ['logs', id], { encoding: 'utf8' }); return `${r.stdout}${r.stderr}`; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = (s: string) => new TextEncoder().encode(s);
let id = '', url = '';
before(async () => {
  id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !logs(id).includes('Server is ready'); i++) await wait(100);
});
after(() => { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } });

// what the broker gets: every subject published on it, seen by a second connection
async function watcher(): Promise<{ nc: NatsConnection; seen: string[] }> {
  const nc = await connect({ servers: url });
  const seen: string[] = [];
  const sub = nc.subscribe('>');
  void (async () => { for await (const m of sub) seen.push(m.subject); })();
  await nc.flush();
  return { nc, seen };
}
// a filter that starts like the stream's subjects and carries a whole PUB: "PUB <request subject>.biz.x 0", an empty payload, then
// "PUB injected.<what> 2" with "hi", then the rest of the real request line under the subject biz.y
const evil = (what: string) => `biz.x 0\r\n\r\nPUB injected.${what} 2\r\nhi\r\nPUB biz.y`;

test('readFilter and readLast with CR/LF in the filter: nothing is published, a safe answer', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'BIZ', subjects: ['biz.>'], max_msgs_per_subject: 1, allow_direct: true });
  const js = pub.jetstream();
  await js.publish('biz.erp.article.created.A-1', enc('{"data":{"article_no":"A-1"}}'));
  const w = await watcher();
  const c = createNatsConnector();
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);

    const r = await c.readFilter!(evil('readfilter')).catch((e: unknown) => e);
    const l = await c.readLast!([evil('readlast'), 'biz.*.article.*.A-1\nPUB injected.newline 2\nhi\nPUB biz.z']).catch((e: unknown) => e);
    await w.nc.flush();
    await wait(500);
    assert.deepEqual(w.seen.filter((s) => s.startsWith('injected.')), [], 'no protocol line of the filter reached the broker');
    assert.deepEqual(r, { subjects: 0, read: 0 }, 'readFilter: an unsafe filter reads nothing');
    assert.equal(l, 0, 'readLast: an unsafe filter reads nothing');
    // the safe ones still work
    assert.deepEqual(await c.readFilter!('biz.erp.article.*.*'), { subjects: 1, read: 1 });
    assert.equal(await c.readLast!(['biz.erp.article.*.A-1', 'biz.erp.article.*.A-1 ']), 1, 'the safe filter is read, the one with a blank skipped');
  } finally { await c.close(); await w.nc.close(); await pub.close(); }
});

test('a subject the broker holds with a control character never goes into a request: not as a kind filter of the scan, not to direct get', async () => {
  const pub = await connect({ servers: url });
  const jsm = await pub.jetstreamManager();
  await jsm.streams.add({ name: 'CTL', subjects: ['ctl.>'], max_msgs_per_subject: 1, allow_direct: true });
  const js = pub.jetstream();
  // more subjects than the history limit: the scan reads it by kind, one filter per kind (subject without its last token)
  for (let i = 0; i < 6; i++) await js.publish(`ctl.erp.order.created.O-${i}`, enc(`{"o":${i}}`));
  for (let i = 0; i < 3; i++) await js.publish(`ctl.erp.bad\u0001kind.created.B-${i}`, enc(`{"b":${i}}`));
  await js.publish('ctl.f.w1.Order.erp-co.created.X\u0001Y', enc('{"x":1}'));
  await js.publish('ctl.f.w1.Order.erp-co.created.X-2', enc('{"x":2}'));
  const info = await jsm.streams.info('CTL', { subjects_filter: '>' });
  assert.ok(Object.keys(info.state.subjects ?? {}).some((s) => s.includes('\u0001')), 'the broker keeps a subject with a control character');
  const c = createNatsConnector({ historyLimit: 4 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    await c.subscribeAll((m) => got.push(m));
    for (let i = 0; i < 200 && c.info().scan?.state !== 'done'; i++) await wait(100);
    const hist = got.filter((m) => m.meta?.['stream'] === 'CTL');
    assert.ok(hist.some((m) => m.topic.startsWith('ctl.erp.order.created.')), 'the other kinds of the stream are read');
    assert.deepEqual(hist.filter((m) => m.topic.includes('bad\u0001kind')).map((m) => m.topic), [], 'a kind whose filter has a control character is skipped');

    got.length = 0;
    assert.equal(await c.readLast!(['ctl.f.w1.*.erp-co.*.*']), 1, 'only the safe subject is read by direct get');
    assert.deepEqual(got.map((m) => m.topic), ['ctl.f.w1.Order.erp-co.created.X-2']);
  } finally { await c.close(); await pub.close(); }
});
