// SEC-10 oracle (audit 0.2.14 #10): a hostile or very busy broker could fill the Explorer's memory during the scan — the scan had no
// deadline, its drains no bound but the stream's own count, and every live message that arrived meanwhile was held. Now: the scan ends
// after scanMs (default 5 minutes) — state done, the streams it did not finish noted in partial (kind ">"); every drain of the scan
// stops at the history limit; while it runs only the last live message per subject is held, at most heldMax subjects (default 50,000;
// the oldest go, the newest stay). Real NATS 2.10 in Docker, a fresh server per test.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { connect } from 'nats';
import type { JetStreamClient, JetStreamManager, NatsConnection } from 'nats';
import type { Message } from '@uns-explorer/core';
import * as nats from '../src/index.ts';
import { createNatsConnector } from '../src/index.ts';

const containers: string[] = [];
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
// the server logs to stderr: its ready line is there, not in stdout
const logs = (id: string) => { const r = spawnSync('docker', ['logs', id], { encoding: 'utf8' }); return `${r.stdout}${r.stderr}`; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const enc = (s: string) => new TextEncoder().encode(s);
after(() => { for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } } });

async function server(): Promise<{ url: string; pub: NatsConnection; js: JetStreamClient; jsm: JetStreamManager }> {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', 'nats:2.10-alpine', '-js']);
  containers.push(id);
  let url = '';
  for (let i = 0; ; i++) { try { url = `127.0.0.1:${sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!}`; break; } catch (e) { if (i > 50) throw e; await wait(100); } }
  for (let i = 0; i < 80 && !logs(id).includes('Server is ready'); i++) await wait(100);
  const pub = await connect({ servers: url });
  return { url, pub, js: pub.jetstream(), jsm: await pub.jetstreamManager() };
}
const fill = async (js: JetStreamClient, subject: (i: number) => string, n: number) => {
  for (let i = 0; i < n; i += 250) await Promise.all(Array.from({ length: Math.min(250, n - i) }, (_, k) => js.publish(subject(i + k), enc(`{"i":${i + k}}`))));
};
const isHistory = (m: Message) => m.meta?.['history'] === 'true';

test('the defaults: the scan ends after 5 minutes, at most 50,000 live subjects are held', () => {
  const n = nats as unknown as Record<string, unknown>;
  assert.equal(n['SCAN_MS'], 5 * 60 * 1000);
  assert.equal(n['HELD_MAX'], 50000);
});

test('the scan ends at its deadline: done, what it did not finish noted as partial, what it read kept; reading after it works', async () => {
  const { url, pub, js, jsm } = await server();
  await jsm.streams.add({ name: 'ONE', subjects: ['one.>'] });
  await jsm.streams.add({ name: 'TWO', subjects: ['two.>'] });
  await fill(js, (i) => `one.s${i}`, 1000);
  await fill(js, (i) => `two.s${i}`, 1200);
  const c = createNatsConnector({ scanMs: 250 } as Parameters<typeof createNatsConnector>[0]);
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    const t0 = Date.now();
    // a slow reader: 1 ms per history message, the whole scan would take > 2 s
    await c.subscribeAll((m) => { got.push(m); if (isHistory(m)) { const t = Date.now(); while (Date.now() - t < 1) { /* busy */ } } });
    const ms = Date.now() - t0;
    const hist = got.filter(isHistory);
    assert.equal(c.info().scan?.state, 'done');
    assert.ok(ms < 1500, `the scan ended near its deadline (${ms} ms)`);
    assert.ok(hist.length > 0 && hist.length < 1000, `read in part (${hist.length})`);
    const partial = c.info().partial ?? [];
    assert.deepEqual(partial.map((p) => [p.stream, p.kind, p.subjects]), [['ONE', '>', 1000], ['TWO', '>', 1200]], 'both streams noted, the whole stream (">")');
    assert.equal(partial[0]!.read, hist.filter((m) => m.meta?.['stream'] === 'ONE').length, 'ONE: as many as it read');
    assert.equal(partial[1]!.read, 0, 'TWO: not reached');
    assert.equal(await c.readLast!(['two.s7']), 1, 'reading by filter after the scan works');
  } finally { await c.close(); await pub.close(); }
});

test('every drain of the scan stops at the history limit: a stream that grew past it after the stream list gives at most the limit', async () => {
  const { url, pub, js, jsm } = await server();
  // 60 streams of one subject are read first (fewest subjects first), GROW (40 subjects in the list) last
  for (let i = 0; i < 60; i++) { await jsm.streams.add({ name: `S${i}`, subjects: [`s${i}.>`] }); await js.publish(`s${i}.x`, enc('{}')); }
  await jsm.streams.add({ name: 'GROW', subjects: ['grow.>'] });
  await fill(js, (i) => `grow.g${i}`, 40);
  const c = createNatsConnector({ historyLimit: 50 });
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    let grown: Promise<void> | undefined;
    await c.subscribeAll((m) => {
      got.push(m);
      // the first history message: the stream list is taken — GROW grows to 400 subjects before its turn
      grown ??= (async () => { for (let i = 40; i < 400; i++) pub.publish(`grow.g${i}`, enc(`{"i":${i}}`)); await pub.flush(); })();
    });
    await grown;
    assert.ok((await jsm.streams.info('GROW')).state.num_subjects! >= 400, 'GROW grew');
    const g = got.filter((m) => isHistory(m) && m.meta?.['stream'] === 'GROW');
    assert.ok(g.length > 0 && g.length <= 50, `GROW: at most the limit of 50, got ${g.length}`);
  } finally { await c.close(); await pub.close(); }
});

test('live during the scan: the last message per subject, at most heldMax subjects (the newest stay), after every history message', async () => {
  const { url, pub, js, jsm } = await server();
  await jsm.streams.add({ name: 'BIG', subjects: ['big.>'] });
  await fill(js, (i) => `big.s${i}`, 3000);
  const c = createNatsConnector({ heldMax: 5 } as Parameters<typeof createNatsConnector>[0]);
  try {
    await c.connect({ url: `nats://${url}` });
    const got: Message[] = [];
    let fired = false;
    await c.subscribeAll((m) => {
      got.push(m);
      if (fired || !isHistory(m)) return;
      // the scan runs and the live subscription stands: 20 subjects, three messages each
      fired = true;
      for (let k = 0; k < 3; k++) for (let i = 0; i < 20; i++) pub.publish(`live.s${i}`, enc(`{"i":${i},"k":${k}}`));
      void pub.flush();
    });
    assert.equal(got.filter((m) => isHistory(m) && m.topic.startsWith('big.')).length, 3000, 'the history is whole');
    await wait(300);
    const live = got.filter((m) => m.topic.startsWith('live.'));
    assert.deepEqual(live.map((m) => [m.topic, JSON.parse(new TextDecoder().decode(m.payload)).k]),
      [['live.s15', 2], ['live.s16', 2], ['live.s17', 2], ['live.s18', 2], ['live.s19', 2]], 'the 5 newest subjects, their last message each');
    assert.ok(got.findIndex((m) => m.topic.startsWith('live.')) > got.map(isHistory).lastIndexOf(true), 'after every history message');
  } finally { await c.close(); await pub.close(); }
});
