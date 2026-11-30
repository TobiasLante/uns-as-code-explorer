// UX-P11A oracle: createSession (packages/session/src/session.ts) — the hub recording after the hotfix replayed through ingest and
// through a fake connector, with and without the real model; every expectation comes from the merged packages on their own.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Message } from '@uns-explorer/core';
import type { Connector, ConnectOptions } from '@uns-explorer/connector-api';
import { decodeWith } from '@uns-explorer/decoder-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { classify } from '@uns-explorer/classify';
import { assess } from '@uns-explorer/quality';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import { createRecordIndex } from '@uns-explorer/records';
import { createSession } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let msgs: Message[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-session-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  msgs = readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    return { topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } };
  });
});
after(() => rmSync(dir, { recursive: true, force: true }));

const fake = (): Connector & { opts?: ConnectOptions; closed: number; feed: (m: Message) => void } => {
  let cb: ((m: Message) => void) | undefined;
  const c = {
    kind: 'nats' as const, closed: 0, opts: undefined as ConnectOptions | undefined,
    async connect(o: ConnectOptions) { c.opts = o; },
    async subscribeAll(f: (m: Message) => void) { cb = f; },
    info: () => ({ kind: 'nats' as const, url: c.opts?.url ?? '', streams: [] }),
    async close() { c.closed++; cb = undefined; },
    feed: (m: Message) => cb?.(m),
  };
  return c;
};
const byTopic = () => { const m = new Map<string, Message[]>(); for (const x of msgs) m.set(x.topic, [...(m.get(x.topic) ?? []), x]); return m; };

test('without a model: tree, last decoded value, samples, meta and classification of every topic', () => {
  const s = createSession({ connector: fake(), decoders: [jsonDecoder], separator: '.' });
  for (const m of msgs) s.ingest(m);
  const groups = byTopic();
  assert.equal(s.tree.root.total, msgs.length);
  assert.deepEqual(s.topics().map((t) => t.topic), [...groups.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  for (const [topic, list] of groups) {
    const t = s.topic(topic)!;
    const last = list.at(-1)!;
    assert.equal(t.node, s.tree.find(topic), topic);
    assert.deepEqual(t.last, decodeWith([jsonDecoder], last), topic);
    assert.deepEqual(t.meta, last.meta, topic);
    const want = list.slice(-50).map((m) => { const d = decodeWith([jsonDecoder], m); return d?.ok ? { receivedAt: m.receivedAt, value: d.value } : { receivedAt: m.receivedAt }; });
    assert.deepEqual(t.samples, want, topic);
    const lv = t.last?.ok ? t.last.value : undefined;
    assert.deepEqual(t.classification, classify({ ...(lv !== undefined ? { value: lv } : {}), stream: last.meta!['stream']!, times: want.map((x) => x.receivedAt) }), topic);
    assert.equal(t.resolution, undefined);
  }
  assert.equal(s.records(), undefined);
  assert.equal(s.model(), undefined);
  const probe = [...groups.keys()].find((k) => k.includes('zz_probe'))!;
  assert.equal(s.topic(probe)!.last, undefined, 'the probe payload decodes with no decoder');
  assert.equal(s.topic('no.such.topic'), undefined);
});

test('samples: sampleSize keeps the newest; quality is assess(samples, now)', () => {
  const s = createSession({ connector: fake(), decoders: [jsonDecoder], separator: '.', sampleSize: 3 });
  for (const m of msgs) s.ingest(m);
  const [topic, list] = [...byTopic()].find(([, l]) => l.length > 5)!;
  assert.deepEqual(s.topic(topic)!.samples.map((x) => x.receivedAt), list.slice(-3).map((m) => m.receivedAt));
  const now = list.at(-1)!.receivedAt + 1000;
  assert.deepEqual(s.quality(topic, now), assess(s.topic(topic)!.samples, now));
  assert.equal(s.quality('no.such.topic', now), undefined);
  const mqtt = createSession({ connector: fake(), decoders: [jsonDecoder], separator: '/' });
  mqtt.ingest({ topic: 'a/b', payload: new TextEncoder().encode('1'), receivedAt: 5, meta: { qos: '1', retained: 'true' } });
  assert.deepEqual(mqtt.topic('a/b')!.classification, classify({ value: 1, mqtt: { qos: 1, retained: true }, times: [5] }), 'MQTT meta → mqtt hint');
  mqtt.ingest({ topic: 'k.x', payload: new TextEncoder().encode('{}'), receivedAt: 6, meta: { key: 'true', compacted: 'false' } });
  assert.deepEqual(mqtt.topic('k.x')!.classification, classify({ value: {}, kafka: { key: true, compacted: false }, times: [6] }), 'Kafka meta → kafka hint');
});

test('with the model: every topic resolved; the records are those the index builds from the business messages', () => {
  const s = createSession({ connector: fake(), decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const m of msgs) s.ingest(m);
  const patterns = collectPatterns(model, 'werk1');
  assert.deepEqual(s.model()!.patterns, patterns);
  for (const t of s.topics()) assert.deepEqual(t.resolution, resolveTopic(t.topic, model, 'werk1', patterns), t.topic);
  const want = createRecordIndex(model, 'werk1');
  for (const m of msgs) {
    const r = resolveTopic(m.topic, model, 'werk1', patterns);
    if (r.kind !== 'record') continue;
    const d = decodeWith([jsonDecoder], m);
    want.add({ topic: m.topic, sourceId: r.source.sourceId, eventType: r.eventType, id: r.id, value: d?.ok ? d.value : undefined, receivedAt: m.receivedAt });
  }
  assert.deepEqual(s.records()!.all(), want.all());
  assert.ok(want.all().length > 100);
});

test('setModel after the messages: topics resolved again, the index rebuilt from each topic\'s LAST message', () => {
  const s = createSession({ connector: fake(), decoders: [jsonDecoder], separator: '.' });
  for (const m of msgs) s.ingest(m);
  s.setModel(model, 'werk1');
  const patterns = collectPatterns(model, 'werk1');
  for (const t of s.topics()) assert.deepEqual(t.resolution, resolveTopic(t.topic, model, 'werk1', patterns), t.topic);
  const want = createRecordIndex(model, 'werk1');
  for (const [topic, list] of byTopic()) {
    const r = resolveTopic(topic, model, 'werk1', patterns);
    if (r.kind !== 'record') continue;
    const m = list.at(-1)!;
    const d = decodeWith([jsonDecoder], m);
    want.add({ topic, sourceId: r.source.sourceId, eventType: r.eventType, id: r.id, value: d?.ok ? d.value : undefined, receivedAt: m.receivedAt });
  }
  assert.deepEqual(s.records()!.all(), want.all());
  s.setModel(model, 'nowhere');
  assert.equal(s.model()!.site, 'nowhere');
  assert.ok(s.topics().every((t) => t.resolution?.kind === 'unknown'), 'an unknown site resolves nothing');
});

test('start connects with the options and feeds every message to ingest; stop closes the connector', async () => {
  const c = fake();
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x:4222', user: 'u' });
  assert.deepEqual(c.opts, { url: 'nats://x:4222', user: 'u' });
  for (const m of msgs.slice(0, 20)) c.feed(m);
  assert.equal(s.tree.root.total, 20);
  await s.stop();
  assert.equal(c.closed, 1);
});
