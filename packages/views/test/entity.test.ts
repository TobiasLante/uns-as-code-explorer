// UX-P19B oracle: entityDetail (packages/views/src/entity.ts) — one plant instance, live: path, children, the attributes of its
// profile with role, unit, the topics that deliver them and the current value, its sources, the real last message, the records
// that name it. The hub recording replayed into a session with the real model at unsac/10.3.0, and a hand-made model.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Instance } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { entityDetail, valueText } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-entity-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const w = () => model.sites.find((x) => x.name === 'werk1')!;
const instOf = (t: ReturnType<Session['topics']>[number]): string | undefined => {
  const r = t.resolution;
  return r && (r.kind === 'property' || r.kind === 'decision' || r.kind === 'moved' || r.kind === 'kpi') ? r.instance.id : undefined;
};

test('real: sgm-004 — path and children, every attribute with its topics and the current value, sources, last message', () => {
  const d = entityDetail(s, 'sgm-004')!;
  const inst = w().instances.find((i) => i.id === 'sgm-004')!;
  const path: string[] = [];
  for (let at: Instance | undefined = inst; at; at = w().instances.find((i) => i.id === at!.partOf)) path.unshift(at.id);
  assert.deepEqual([d.id, d.name, d.level, d.profileId, d.path], ['sgm-004', inst['name'], inst['equipmentLevel'], inst['class'], path]);
  const prof = model.profiles.find((p) => p.profileId === inst['class'])!;
  assert.equal(d.profileName, typeof prof.json['displayName'] === 'string' ? prof.json['displayName'] : prof.profileId);
  assert.deepEqual(d.attributes.map((a) => a.name), prof.properties.map((p) => p.name));
  for (const a of d.attributes) {
    const p = prof.properties.find((x) => x.name === a.name)!;
    assert.equal(a.role, typeof p['valueType'] === 'string' ? p['valueType'] : undefined, a.name);
    assert.equal(a.unit, typeof p['unit'] === 'string' ? p['unit'] : undefined, a.name);
    const ts = s.topics().filter((t) => t.resolution?.kind === 'property' && t.resolution.instance.id === 'sgm-004' && t.resolution.property.name === a.name);
    assert.deepEqual(a.topics, ts.map((t) => t.topic).sort(), a.name);
    if (ts.length === 0) { assert.deepEqual([a.value, a.at], [undefined, undefined], a.name); continue; }
    const newest = ts.reduce((x, y) => (y.samples.at(-1)!.receivedAt > x.samples.at(-1)!.receivedAt ? y : x));
    assert.equal(a.at, newest.samples.at(-1)!.receivedAt, a.name);
    assert.equal(a.value, newest.last?.ok ? valueText(newest.last.value) : undefined, a.name);
  }
  assert.ok(d.attributes.some((a) => a.topics.length > 1), 'an attribute with several topics (#n)');
  assert.ok(d.attributes.some((a) => a.value !== undefined) && d.attributes.some((a) => a.topics.length === 0));
  assert.deepEqual(d.sources.map((x) => x.sourceId), w().sources.filter((x) => x.json['instanceRef'] === 'sgm-004').map((x) => x.sourceId).sort());
  assert.ok(d.sources.every((x) => x.mappings > 0) && d.sources.length > 0);
  const mine = s.topics().filter((t) => instOf(t) === 'sgm-004');
  const last = mine.reduce((x, y) => (y.samples.at(-1)!.receivedAt > x.samples.at(-1)!.receivedAt ? y : x));
  assert.deepEqual(d.lastMessage, { topic: last.topic, at: last.samples.at(-1)!.receivedAt, ...(last.last?.ok ? { json: JSON.stringify(last.last.value, null, 2) } : {}) });
  const kids = w().instances.filter((i) => i.partOf === inst.partOf).map((i) => i.id);
  assert.ok(kids.includes('sgm-004'));
  assert.deepEqual(entityDetail(s, inst.partOf!)!.children, [...kids].sort(), 'the parent lists its children');
});

test('real: the records that name a machine — newest first, at most 20, with the field', () => {
  const recs = s.records()!.all();
  const target = w().instances.find((i) => recs.some((r) => Object.values(r.data).some((v) => v === i.id)))!;
  assert.ok(target, 'some record names a plant instance');
  const d = entityDetail(s, target.id)!;
  const want = recs.flatMap((r) => { const f = Object.keys(r.data).find((k) => r.data[k] === target.id || (typeof target['code'] === 'string' && r.data[k] === target['code'])); return f ? [{ key: `${r.sourceId}/${r.id}`, ...(r.label !== undefined ? { label: r.label } : {}), field: f, at: r.receivedAt }] : []; })
    .sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1)).slice(0, 20);
  assert.deepEqual(d.records, want);
  assert.equal(entityDetail(s, 'no-such-instance'), undefined);
  const bare = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  assert.equal(entityDetail(bare, 'sgm-004'), undefined, 'no model');
});

test('hand-made: a cycle in partOf stops the path; code matches records; a profile not in the model; no topics', () => {
  const M: Model = {
    tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
    contract: { path: 'c', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' } } } },
    profiles: [{ path: 'p', profileId: 'P-M', json: { profileId: 'P-M' }, properties: [{ name: 'temp', valueType: 'PV', unit: 'CEL', delivery: 'telemetry' }, { name: 'id', valueType: 7 }], constraints: [] },
      { path: 'o', profileId: 'P-O', json: { profileId: 'P-O' }, properties: [], constraints: [] }],
    sites: [{ name: 's', files: [], instances: [
      { id: 'a', partOf: 'c', file: 'i' }, { id: 'b', partOf: 'a', file: 'i' }, { id: 'c', partOf: 'b', file: 'i', class: 'P-M', code: 'M-C', name: 'Machine C', equipmentLevel: 'Unit' },
      { id: 'x', partOf: 'gone', file: 'i', class: 'P-Gone' }, { id: 'k2', partOf: 'c', file: 'i' }, { id: 'k1', partOf: 'c', file: 'i' }],
      sources: [{ path: 's1', sourceId: 'z-src', json: { sourceId: 'z-src', instanceRef: 'c', sourceType: 'mtconnect', dataItemMappings: [{}, {}] } },
        { path: 's2', sourceId: 'a-src', json: { sourceId: 'a-src', instanceRef: 'c', nodeMappings: [{}] } },
        { path: 's3', sourceId: 'orders', json: { sourceId: 'orders', profileRef: 'P-O', columnMappings: [{ column: 'o', smAttribute: 'order_no' }] } }] }],
    payloads: [], problems: [],
  };
  const b = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  b.setModel(M, 's');
  const rec = (id: string, data: JsonObject, at: number) => b.records()!.add({ topic: `t.${id}`, sourceId: 'orders', eventType: 'created', id, value: { data }, receivedAt: at });
  rec('O1', { order_no: 'O1', machine: 'M-C' }, 10); rec('O2', { order_no: 'O2', where: 'c' }, 20); rec('O3', { order_no: 'O3', n: 5 }, 30);
  const d = entityDetail(b, 'c')!;
  assert.deepEqual(d, {
    id: 'c', name: 'Machine C', level: 'Unit', profileId: 'P-M', profileName: 'P-M', path: ['a', 'b', 'c'], children: ['a', 'k1', 'k2'],
    attributes: [{ name: 'temp', role: 'PV', unit: 'CEL', delivery: 'telemetry', topics: [] }, { name: 'id', topics: [] }],
    sources: [{ sourceId: 'a-src', sourceType: '', mappings: 1 }, { sourceId: 'z-src', sourceType: 'mtconnect', mappings: 2 }],
    records: [{ key: 'orders/O2', label: 'Order', field: 'where', at: 20 }, { key: 'orders/O1', label: 'Order', field: 'machine', at: 10 }],
  }, 'the cycle a → c → b → a ends the path at the first repeat; no topic → no lastMessage');
  const x = entityDetail(b, 'x')!;
  assert.deepEqual([x.path, x.profileId, x.profileName, x.attributes], [['x'], 'P-Gone', undefined, []], 'unknown parent ends the path; unknown profile: no name, no attributes');
});
