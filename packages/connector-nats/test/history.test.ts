// UX-P13A oracle: the NATS connector reads what the JetStream streams already hold (packages/connector-nats/src/nats.ts), against
// real NATS servers with JetStream in Docker (nats:2.10-alpine, a fresh server per test: the connector reads every stream). Only
// the TEST publishes; the connector reads with ordered consumers, which ack nothing. Payloads are real messages of the hub recording.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { connect } from 'nats';
import type { JetStreamClient, JetStreamManager, NatsConnection } from 'nats';
import type { Message } from '@uns-explorer/core';
import { createNatsConnector, NATS_HISTORY_LIMIT } from '../src/index.ts';

const IMAGE = 'nats:2.10-alpine';
const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const latest = join(hubRoot, readdirSync(hubRoot).sort().at(-1)!);
const containers: string[] = [];
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 5000) { const t = Date.now(); while (!cond() && Date.now() - t < ms) await wait(25); }
after(() => { for (const id of containers) { try { sh('docker', ['rm', '-f', id]); } catch { /* gone */ } } });

async function server(): Promise<{ url: string; pub: NatsConnection; js: JetStreamClient; jsm: JetStreamManager }> {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', IMAGE, '-js']);
  containers.push(id);
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  const url = `127.0.0.1:${port}`;
  const pub = await connect({ servers: url });
  return { url, pub, js: pub.jetstream(), jsm: await pub.jetstreamManager() };
}
const enc = (s: string) => new TextEncoder().encode(s);
const recs = readFileSync(join(latest, 'recording.jsonl'), 'utf8').trim().split('\n')
  .map((l) => JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string })
  .filter((r) => !r.subject.includes('#'));
const hubStreams = (JSON.parse(readFileSync(join(latest, 'streams.json'), 'utf8')) as { streams: { name: string; subjects: string[] }[] }).streams;
const bytes = (r: { data: string; encoding: string }) => Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8');
// what the stream holds at seq, as the connector must deliver it (time: the stored time, ±1 ms for the nanosecond rounding)
async function stored(jsm: JetStreamManager, stream: string, q: { seq: number } | { last_by_subj: string }) {
  const sm = await jsm.streams.getMessage(stream, q);
  return { topic: sm.subject, data: Buffer.from(sm.data).toString('base64'), time: sm.time.getTime(), stream };
}
const view = (m: Message) => ({ topic: m.topic, data: Buffer.from(m.payload).toString('base64'), time: m.receivedAt, stream: m.meta?.['stream'] ?? '', history: m.meta?.['history'] });
function sameMessages(got: ReturnType<typeof view>[], want: Awaited<ReturnType<typeof stored>>[], what: string) {
  const key = (x: { stream: string; topic: string; data: string }) => `${x.stream} ${x.topic} ${x.data}`;
  assert.deepEqual(got.map(key).sort(), want.map(key).sort(), what);
  for (const g of got) {
    const w = want.find((x) => key(x) === key(g))!;
    assert.ok(Math.abs(g.time - w.time) <= 1, `${what}: ${g.topic} has the stored time ${w.time}, not ${g.time}`);
    assert.equal(g.history, 'true', `${what}: ${g.topic} is marked history`);
  }
}

test('history: before subscribeAll resolves, the last message of every subject of every stream, with its stream, stored time and history=true', async () => {
  const { url, pub, js, jsm } = await server();
  for (const s of hubStreams) await jsm.streams.add({ name: s.name, subjects: s.subjects });
  await jsm.streams.add({ name: 'EMPTY', subjects: ['empty.>'] });
  const sample = hubStreams.flatMap((s) => recs.filter((r) => r.stream === s.name).slice(0, 40));
  assert.ok(new Set(sample.map((r) => r.stream)).size >= 3, 'messages of at least three streams');
  for (const r of sample) await js.publish(r.subject, bytes(r));
  // a second message on some subjects: the history is the LAST one, not the first
  const again = sample.filter((_, i) => i % 7 === 0);
  for (const r of again) await js.publish(r.subject, enc(`{"again":${JSON.stringify(r.subject)}}`));
  const kv = await js.views.kv('UX_TEST');
  await kv.put('some.key', enc('{"kv":1}'));
  pub.publish('outside.any.stream', enc('{"core":1}'));
  await pub.flush();

  const want: Awaited<ReturnType<typeof stored>>[] = [];
  for (const s of hubStreams) {
    const subjects = [...new Set(sample.filter((r) => r.stream === s.name).map((r) => r.subject))];
    for (const subj of subjects) want.push(await stored(jsm, s.name, { last_by_subj: subj }));
  }
  assert.ok(want.some((w) => w.data === Buffer.from(enc(`{"again":${JSON.stringify(w.topic)}}`)).toString('base64')), 'some subjects carry their second message');

  const c = createNatsConnector();
  await c.connect({ url: `nats://${url}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  sameMessages(got.map(view), want, 'the history');
  assert.equal(got.filter((m) => m.topic.startsWith('$')).length, 0, 'nothing of the KV bucket ($KV.…)');
  assert.ok(!got.some((m) => m.topic === 'outside.any.stream'), 'a core message published before connecting is gone');
  await c.close();
  await pub.close();
});

test('live during the read: buffered and delivered after every history message; then live without the history mark; no _R_ or _INBOX', async () => {
  const { url, pub, js, jsm } = await server();
  await jsm.streams.add({ name: 'BIG', subjects: ['big.>'] });
  for (let i = 0; i < 3000; i += 300) await Promise.all(Array.from({ length: 300 }, (_, k) => js.publish(`big.s${i + k}`, enc(`{"i":${i + k}}`))));
  const c = createNatsConnector();
  await c.connect({ url: `nats://${url}` });
  const got: Message[] = [];
  let done = false; let during = 0;
  const p = c.subscribeAll((m) => got.push(m)).then(() => { done = true; });
  // live messages for as long as the read runs: on a subject outside the streams, and on a subject of BIG
  while (!done) { pub.publish('live.tick', enc(`{"n":${during}}`)); pub.publish('big.live', enc(`{"live":${during}}`)); during++; await wait(2); }
  await p;
  const hist = got.filter((m) => m.meta?.['history'] === 'true');
  assert.equal(hist.filter((m) => m.topic.startsWith('big.s')).length, 3000, 'the 3000 subjects of BIG are history');
  pub.publish('live.after', enc('{"after":1}'));
  pub.publish('big.s1', enc('{"after":2}'));
  pub.publish('_R_.reply.abc', enc('{}'));
  pub.publish('_INBOX.xyz', enc('{}'));
  await pub.flush();
  await until(() => got.some((m) => m.topic === 'live.after') && got.some((m) => m.topic === 'big.s1' && m.meta?.['history'] === undefined));
  const lastHist = got.map((m) => m.meta?.['history'] === 'true').lastIndexOf(true);
  const firstLive = got.findIndex((m) => m.meta?.['history'] !== 'true');
  assert.ok(firstLive > lastHist, `every history message comes before the first live one (last history at ${lastHist}, first live at ${firstLive})`);
  assert.ok(during > 0, 'live messages were published while the history was read');
  // a tick published before the subscription reached the server cannot arrive; from the first one that did, none is lost
  const tickNs = () => got.filter((m) => m.topic === 'live.tick').map((m) => (JSON.parse(Buffer.from(m.payload).toString()) as { n: number }).n);
  await until(() => tickNs().includes(during - 1));
  const ticks = tickNs();
  // SEC-10 (audit 0.2.14 #10, a contract change): during the read only the last live message of each subject is held — a busy or
  // hostile broker filled the memory with every one. The ticks of the read come as one; from the held one on none is lost, in order.
  assert.ok(ticks.length > 0 && ticks.length < during / 2, `the ticks of the read come as one (${ticks.length} of ${during})`);
  assert.deepEqual(ticks, Array.from({ length: during - ticks[0]! }, (_, i) => ticks[0]! + i), 'from the held one on no live message is lost, and they keep their order');
  assert.equal(got.filter((m) => m.topic.startsWith('big.s') && m.meta?.['history'] !== 'true').length, 1, 'a history delivery never shows up a second time as live (big.s1 after is the only live one)');
  const after = got.find((m) => m.topic === 'big.s1' && m.meta?.['history'] === undefined)!;
  assert.deepEqual(after.meta, { stream: 'BIG' }, 'a live message of a stream: its stream, no history mark');
  assert.ok(Math.abs(after.receivedAt - Date.now()) < 5000, 'a live message has the receive time');
  assert.equal(got.find((m) => m.topic === 'live.after')!.meta, undefined, 'a live message outside the streams: no meta');
  assert.ok(!got.some((m) => m.topic.startsWith('_R_.') || m.topic.startsWith('_INBOX.')), 'no reply subjects');
  await c.close();
  await pub.close();
});

test('historyLimit 50: more subjects than 50 → the newest 50 messages of that stream; exactly 50 or fewer subjects → the last per subject', async () => {
  const { url, pub, js, jsm } = await server();
  await jsm.streams.add({ name: 'WIDE', subjects: ['wide.>'] });
  await jsm.streams.add({ name: 'EXACT', subjects: ['exact.>'] });
  await jsm.streams.add({ name: 'NARROW', subjects: ['narrow.>'] });
  for (let i = 0; i < 51; i++) await js.publish(`wide.s${i}`, enc(`{"wide":${i}}`));
  await js.publish('wide.s0', enc('{"wide":"again"}'));
  for (let round = 0; round < 2; round++) for (let i = 0; i < 50; i++) await js.publish(`exact.s${i}`, enc(`{"exact":${i},"round":${round}}`));
  for (let round = 0; round < 30; round++) for (let i = 0; i < 3; i++) await js.publish(`narrow.s${i}`, enc(`{"narrow":${i},"round":${round}}`));
  const want: Awaited<ReturnType<typeof stored>>[] = [];
  const last = (await jsm.streams.info('WIDE')).state.last_seq;
  assert.equal(last, 52);
  for (let seq = last - 49; seq <= last; seq++) want.push(await stored(jsm, 'WIDE', { seq }));
  for (let i = 0; i < 50; i++) want.push(await stored(jsm, 'EXACT', { last_by_subj: `exact.s${i}` }));
  for (let i = 0; i < 3; i++) want.push(await stored(jsm, 'NARROW', { last_by_subj: `narrow.s${i}` }));
  assert.ok(!want.some((w) => w.topic === 'wide.s1'), 'the oldest WIDE messages are not in the newest 50');

  const c = createNatsConnector({ historyLimit: 50 });
  await c.connect({ url: `nats://${url}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  sameMessages(got.map(view), want, 'limit 50');
  await c.close();

  // the default limit is far above 50: 60 subjects all come, one each
  assert.equal(NATS_HISTORY_LIMIT, 20000);
  const d = createNatsConnector();
  await d.connect({ url: `nats://${url}` });
  await jsm.streams.add({ name: 'SIXTY', subjects: ['sixty.>'] });
  for (let i = 0; i < 60; i++) await js.publish(`sixty.s${i}`, enc(`{"sixty":${i}}`));
  const all: Message[] = [];
  await d.subscribeAll((m) => all.push(m));
  assert.equal(new Set(all.filter((m) => m.meta?.['stream'] === 'SIXTY').map((m) => m.topic)).size, 60);
  assert.equal(all.filter((m) => m.meta?.['stream'] === 'WIDE').length, 51, 'default limit: WIDE has 51 subjects, the last of each');
  await d.close();
  await pub.close();
});

test('only streams: a server without JetStream still delivers live messages, with no history', async () => {
  const id = sh('docker', ['run', '-d', '--rm', '-p', '127.0.0.1::4222', IMAGE]);
  containers.push(id);
  const port = sh('docker', ['port', id, '4222']).split('\n')[0]!.split(':').at(-1)!;
  for (let i = 0; i < 50 && !sh('docker', ['logs', id]).includes('Server is ready'); i++) await wait(100);
  const c = createNatsConnector();
  await c.connect({ url: `nats://127.0.0.1:${port}` });
  const got: Message[] = [];
  await c.subscribeAll((m) => got.push(m));
  const pub = await connect({ servers: `127.0.0.1:${port}` });
  pub.publish('factory.werk1.sgm-004.telemetry.mouldTempC', enc('{"value":93.3}'));
  await pub.flush();
  await until(() => got.length >= 1);
  assert.deepEqual(got.map((m) => [m.topic, m.meta]), [['factory.werk1.sgm-004.telemetry.mouldTempC', undefined]]);
  await c.close();
  await pub.close();
});
