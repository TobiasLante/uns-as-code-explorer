// UX-P15B oracle: topicDetail (packages/views/src/detail.ts) and the changed value in topicRows — the hub recording after the hotfix
// replayed into a session with the real model at unsac/10.3.0, plus hand-made messages for the payload forms and the series.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { topicDetail, topicRows, valueText } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let s: Session;
let end = 0;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-detail-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    const at = Date.parse(r.time); end = Math.max(end, at);
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: at, meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const iso = (t: number) => new Date(t).toISOString();
const round1 = (x: number) => Math.round(x * 10) / 10;
const inner = (v: unknown) => (v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v ? (v as { value: unknown }).value : v);
// the facts before the model part, as the brief lists them
function headFacts(topic: string, now: number): [string, string][] {
  const st = s.topic(topic)!;
  const q = s.quality(topic, now)!;
  const f: [string, string][] = [
    ['class', `${st.classification.kind}${st.classification.certain ? '' : ' (probably)'} — ${st.classification.reason}`],
    ['messages', String(st.node.count)],
    ['rate', `${round1(s.tree.rate(st.node, now))}/s`],
    ['last message', iso(st.samples.at(-1)!.receivedAt)],
  ];
  if (q.medianIntervalMs !== undefined) f.push(['interval', `${Math.round(q.medianIntervalMs)} ms`]);
  if (q.stale) f.push(['stale', 'yes']);
  if (q.latencyMs !== undefined) f.push(['latency', `${Math.round(q.latencyMs)} ms`]);
  if (q.typeChanges > 0) f.push(['type changes', String(q.typeChanges)]);
  if (q.fieldSetChanges > 0) f.push(['field set changes', String(q.fieldSetChanges)]);
  if (st.changedAt !== undefined) f.push(['changed', `${iso(st.changedAt)} · before ${valueText(st.previous!)}`]);
  for (const [k, v] of Object.entries(st.meta ?? {})) f.push([k, v]);
  return f;
}

test('a telemetry property of sgm-004: JSON, the facts with the model part, the 5 minutes as numbers', () => {
  const t = s.topics().find((x) => x.resolution?.kind === 'property' && x.resolution.instance.id === 'sgm-004' && x.history.length > 3
    && x.history.every((h) => h.value === undefined || typeof inner(h.value) === 'number'))!;
  assert.ok(t, 'a numeric property with history');
  const d = topicDetail(s, t.topic, end + 1000)!;
  assert.equal(d.topic, t.topic);
  assert.equal(d.bytes, t.payload.length);
  assert.equal(d.json, JSON.stringify(t.last?.ok ? t.last.value : null, null, 2));
  assert.equal(d.text, undefined, 'JSON: no text');
  assert.equal(d.hex, [...t.payload.slice(0, 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ') + (t.payload.length > 256 ? ' …' : ''));
  const r = t.resolution as Extract<NonNullable<typeof t.resolution>, { kind: 'property' }>;
  const ver = typeof r.profile.json['version'] === 'string' ? r.profile.json['version'] : '';
  const model: [string, string][] = [['model', 'property'], ['machine', r.instance.id], ['profile', ver ? `${r.profile.profileId} ${ver}` : r.profile.profileId],
    ['attribute', r.property.name + (r.index !== undefined ? `#${r.index}` : '')]];
  if (typeof r.property['unit'] === 'string') model.push(['unit', r.property['unit']]);
  if (typeof r.property['delivery'] === 'string') model.push(['delivery', r.property['delivery']]);
  const i95 = r.profile.json['isa95'] as { objectModel?: unknown; part?: unknown } | undefined;
  if (typeof i95?.objectModel === 'string') model.push(['ISA-95', typeof i95.part === 'number' ? `${i95.objectModel} · Part ${i95.part}` : i95.objectModel]);
  assert.deepEqual(d.facts, [...headFacts(t.topic, end + 1000), ...model]);
  assert.ok(d.facts.some(([k]) => k === 'stream'), 'the meta: its stream');
  assert.deepEqual(d.series, { kind: 'numbers', points: t.history.filter((h) => h.value !== undefined).map((h) => ({ t: h.receivedAt, v: inner(h.value) as number })) });
  assert.ok(d.series.kind === 'numbers' && d.series.points.length > 3);
});

test('a business record, a decision and a topic the model does not know: each with its model part; text series as changes', () => {
  const rec = s.topics().find((x) => x.resolution?.kind === 'record')!;
  const r = rec.resolution as Extract<NonNullable<typeof rec.resolution>, { kind: 'record' }>;
  const d = topicDetail(s, rec.topic, end)!;
  const ver = r.profile && typeof r.profile.json['version'] === 'string' ? r.profile.json['version'] : '';
  assert.deepEqual(d.facts.slice(headFacts(rec.topic, end).length), [['model', 'record'], ['source', r.source.sourceId],
    ...(r.profile ? [['profile', ver ? `${r.profile.profileId} ${ver}` : r.profile.profileId] as [string, string]] : []),
    ['entity', r.entity], ['event', r.eventType], ['id', r.id]]);
  assert.equal(d.series.kind, 'changes', 'a record value is an object');
  const dec = s.topics().find((x) => x.resolution?.kind === 'decision')!;
  const rd = dec.resolution as Extract<NonNullable<typeof dec.resolution>, { kind: 'decision' }>;
  const dd = topicDetail(s, dec.topic, end)!;
  assert.deepEqual(dd.facts.slice(-2), [['profile', typeof rd.profile.json['version'] === 'string' ? `${rd.profile.profileId} ${rd.profile.json['version']}` : rd.profile.profileId], ['rule', rd.constraint.name]]);
  assert.deepEqual(dd.facts.slice(-4, -2), [['model', 'decision'], ['machine', rd.instance.id]]);
  const unk = s.topics().find((x) => x.resolution?.kind === 'unknown')!;
  const du = topicDetail(s, unk.topic, end)!;
  assert.deepEqual(du.facts.slice(-2), [['model', 'unknown'], ['not in the model', (unk.resolution as { reason: string }).reason]]);
  assert.equal(topicDetail(s, 'no.such.topic', end), undefined);
});

test('payload forms: text that is not JSON, binary, a long payload; changes; a session without a model has no model part', () => {
  const b = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  const enc = (x: string) => new TextEncoder().encode(x);
  b.ingest({ topic: 'p.text', payload: enc('hello\tworld\nok'), receivedAt: 1000 });
  b.ingest({ topic: 'p.bin', payload: new Uint8Array([0x01, 0xff, 0x41]), receivedAt: 1000 });
  b.ingest({ topic: 'p.ctl', payload: enc('a\u0007b'), receivedAt: 1000 });
  b.ingest({ topic: 'p.long', payload: enc('"' + 'x'.repeat(300) + '"'), receivedAt: 1000 });
  const t = topicDetail(b, 'p.text', 2000)!;
  assert.deepEqual([t.json, t.text, t.bytes], [undefined, 'hello\tworld\nok', 14]);
  assert.deepEqual([topicDetail(b, 'p.bin', 2000)!.text, topicDetail(b, 'p.bin', 2000)!.hex], [undefined, '01 ff 41'], 'not UTF-8');
  assert.equal(topicDetail(b, 'p.ctl', 2000)!.text, undefined, 'a control character');
  const long = topicDetail(b, 'p.long', 2000)!;
  assert.equal(long.hex.split(' ').length, 257, '256 bytes and the …');
  assert.ok(long.hex.endsWith(' …'));
  assert.equal(long.json, JSON.stringify('x'.repeat(300), null, 2));
  for (const [i, v] of ['"on"', '"on"', '"off"', '{"value":"off"}', 'garbage', '"on"'].entries()) b.ingest({ topic: 'p.state', payload: enc(v), receivedAt: 3000 + i });
  const st = topicDetail(b, 'p.state', 4000)!;
  assert.deepEqual(st.series, { kind: 'changes', items: [{ t: 3000, text: '"on"' }, { t: 3002, text: '"off"' }, { t: 3005, text: '"on"' }] },
    'only changes; {"value":"off"} reads as "off"; garbage has no value');
  assert.ok(!st.facts.some(([k]) => k === 'model'), 'no model, no model part');
  assert.deepEqual(st.facts.find(([k]) => k === 'changed'), ['changed', `${iso(3005)} · before "off"`]);
  b.ingest({ topic: 'p.mix', payload: enc('1'), receivedAt: 5000 });
  b.ingest({ topic: 'p.mix', payload: enc('"two"'), receivedAt: 5001 });
  assert.equal(topicDetail(b, 'p.mix', 6000)!.series.kind, 'changes', 'one value that is no number: changes');
  b.ingest({ topic: 'p.none', payload: new Uint8Array([0xff]), receivedAt: 5000 });
  assert.deepEqual(topicDetail(b, 'p.none', 6000)!.series, { kind: 'changes', items: [] }, 'no decoded value at all');
});

test('topicRows: a changed topic carries the value before and when it changed; a group and an unchanged topic do not', () => {
  const b = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  const enc = (x: string) => new TextEncoder().encode(x);
  b.ingest({ topic: 'm.a', payload: enc('{"value":1}'), receivedAt: 10 });
  b.ingest({ topic: 'm.a', payload: enc('{"value":2}'), receivedAt: 20 });
  b.ingest({ topic: 'm.b', payload: enc('5'), receivedAt: 10 });
  b.ingest({ topic: 'm.b', payload: enc('5'), receivedAt: 20 });
  for (let i = 0; i < 3; i++) { b.ingest({ topic: `m.t#${i}`, payload: enc(`${i}`), receivedAt: 10 }); b.ingest({ topic: `m.t#${i}`, payload: enc(`${i + 10}`), receivedAt: 20 }); }
  const rows = topicRows(b, '.', new Set(['m']), 30);
  const a = rows.find((r) => r.key === 'm.a')!;
  assert.deepEqual([a.last, a.prev, a.changedAt], ['2', '1', 20]);
  const bb = rows.find((r) => r.key === 'm.b')!;
  assert.deepEqual([bb.prev, bb.changedAt], [undefined, undefined]);
  const g = rows.find((r) => r.kind === 'group')!;
  assert.ok(g, 'the #-topics form a group');
  assert.deepEqual([g.prev, g.changedAt], [undefined, undefined]);
  // the real recording: every changed topic row carries it
  const real = topicRows(s, '.', new Set(s.topics().map((t) => t.topic.split('.').slice(0, -1)).flatMap((p) => p.map((_, i) => p.slice(0, i + 1).join('.')))), end);
  const changed = real.filter((r) => r.kind === 'node' && s.topic(r.key)?.changedAt !== undefined);
  assert.ok(changed.length > 10);
  for (const r of changed) assert.deepEqual([r.prev, r.changedAt], [valueText(s.topic(r.key)!.previous!), s.topic(r.key)!.changedAt], r.key);
});
