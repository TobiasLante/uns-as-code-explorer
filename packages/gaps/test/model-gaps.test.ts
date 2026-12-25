// UX-P10A oracle: modelGaps (packages/gaps/src/model-gaps.ts) — the real model at unsac/10.3.0 against the topics of both hub
// recordings (expected items computed here from the model and the recording), and a hand-made model for each gap. // per-recording
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, Instance, Profile, JsonObject } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import type { Resolution } from '@uns-explorer/model-match';
import { modelGaps } from '../src/index.ts';
import type { ObservedTopic } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-gaps-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

function observed(d: string): ObservedTopic[] {
  const ps = collectPatterns(model, 'werk1');
  const last = new Map<string, string>();
  for (const l of readFileSync(join(hubRoot, d, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; data: string };
    last.set(r.subject, r.data);
  }
  return [...last].map(([topic, data]) => {
    let lastValue; try { lastValue = JSON.parse(data); } catch { lastValue = undefined; }
    const o: ObservedTopic = { topic, resolution: resolveTopic(topic, model, 'werk1', ps) };
    if (lastValue !== undefined) o.lastValue = lastValue;
    return o;
  });
}
const instOf = (r: Resolution): Instance | undefined => ('instance' in r ? r.instance : undefined);

for (const d of readdirSync(hubRoot).sort()) {
  test(`${d}: silent sources and machines, unknown topics, not JSON, the hub connection, the release title, model problems`, () => {
    const topics = observed(d);
    const gaps = modelGaps({ model, site: 'werk1', topics, connectedUrl: 'tls://unsac-hub-nats:4222' });
    const w = model.sites.find((s) => s.name === 'werk1')!;
    const by = (k: string) => gaps.find((g) => g.kind === k);
    const sending = new Set(topics.flatMap((t) => (t.resolution.kind === 'record' ? [t.resolution.source.sourceId] : [])));
    // an IT source: its profile's category is one of the convention's IT world (OPC UA / MTConnect sources are OT)
    const itCats = ((model.convention!.json['worlds'] as JsonObject)['it'] as JsonObject)['categories'] as string[];
    const it = w.sources.filter((s) => itCats.includes(model.profiles.find((p) => p.profileId === s.json['profileRef'])?.json['category'] as string));
    assert.equal(it.length, 18, 'werk1 has 18 IT sources');
    assert.ok(it.length < w.sources.length, 'and OT sources besides');
    const silentSources = it.map((s) => s.sourceId).filter((s) => !sending.has(s));
    assert.deepEqual(by('silent-sources')?.items, silentSources);
    assert.equal(by('silent-sources')?.title, `${silentSources.length} of ${it.length} IT sources send nothing`);
    assert.deepEqual(by('silent-sources')?.evidence, [`git sites/werk1/sources (${it.length} IT)`, `broker: ${it.length - silentSources.length} sending`]);
    assert.equal(by('silent-sources')?.severity, 'break');
    const machines = w.instances.filter((i) => typeof i['class'] === 'string' && (model.profiles.find((p) => p.profileId === i['class'])?.json['category'] === 'machine'));
    const heard = new Set(topics.map((t) => instOf(t.resolution)?.id).filter(Boolean));
    const silentMachines = machines.map((i) => i.id).filter((id) => !heard.has(id));
    assert.ok(silentMachines.length >= 5 && silentMachines.length < machines.length);
    assert.deepEqual(by('silent-machines')?.items, silentMachines);
    // PIN MOVED 0.2.19 (opt-b3, oracle author, 18.11.2026; owner "1) ja"): only machines with a source can be silent — in this fixture all have one
    assert.equal(by('silent-machines')?.title, `${silentMachines.length} of ${machines.length} machines with a source send nothing`);
    // UNSaC platform subjects (receipts, feedback: first level "unsac") are no topics the model should know (owner 22.10.)
    const unknown = topics.filter((t) => t.resolution.kind === 'unknown' && t.topic.split('.')[0] !== 'unsac').map((t) => `${t.topic} — ${(t.resolution as { reason: string }).reason}`).sort();
    assert.ok(topics.some((t) => t.topic.startsWith('unsac.')), 'the recording has platform subjects');
    assert.deepEqual(by('unknown-topics')?.items, unknown);
    assert.ok(unknown.some((u) => u.includes('zz_probe_0520')));
    assert.deepEqual(by('not-json')?.items, topics.filter((t) => t.lastValue === undefined).map((t) => t.topic).sort());
    const conn = by('connection')!;
    assert.equal(conn.title, "the model's connections are not the broker connected to (unsac-hub-nats:4222)");
    // the addresses are read from the model's own connection files: they are the plant's, so none is written here
    const conns = w.files.filter((f) => f.path.startsWith('sites/werk1/connections/')).map((f) => f.json as { connectionId?: string; server?: string; broker?: string });
    assert.deepEqual(conns.map((c) => c.connectionId).sort(), ['hub', 'mqtt-99', 'mqtt-hub'], 'the three connections of the model');
    assert.deepEqual([...conn.items].sort(), conns.map((c) => `${c.connectionId}: ${c.server ?? c.broker}`).sort());
    assert.ok(conn.items.includes('hub: nats://osf-nats-hub:4222'));
    assert.deepEqual(by('release-title'), { kind: 'release-title', severity: 'note', title: 'release unsac/10.3.0 has no title', evidence: [`git tag unsac/10.3.0 (${model.tag.commit.slice(0, 7)})`], items: [model.tag.subject] });
    // UX-P21B: the equipment model is a compact model, no problem — the real model may have none, and an empty list is never a gap
    assert.deepEqual(by('model-problems')?.items, model.problems.length > 0 ? model.problems.map((p) => `${p.path}: ${p.message}`) : undefined);
  });
}

test('release formats: rule results that name a release without "unsac/" next to ones with it', () => {
  const topics = observed(readdirSync(hubRoot).sort().at(-1)!);
  const values = new Set(topics.flatMap((t) => (t.resolution.kind === 'decision' && t.lastValue && typeof t.lastValue === 'object' && !Array.isArray(t.lastValue) && typeof t.lastValue['releaseVersion'] === 'string' ? [t.lastValue['releaseVersion']] : [])));
  const g = modelGaps({ model, site: 'werk1', topics }).find((x) => x.kind === 'release-format');
  const bare = [...values].filter((v) => !v.startsWith('unsac/')).sort();
  if (bare.length === 0 || bare.length === values.size) assert.equal(g, undefined);
  else assert.deepEqual(g?.items, [...values].sort());
});

// hand-made
const prof = (id: string, category: string): Profile => ({ path: `${id}.json`, profileId: id, json: { category }, properties: [], constraints: [] });
const inst = (id: string, cls?: string): Instance => ({ id, partOf: null, file: 'i', ...(cls ? { class: cls } : {}) });
const M = (subject = 'title ok'): Model => ({
  tag: { name: 'unsac/2.0.0', version: '2.0.0', commit: 'abcdef1234', date: 'd', author: 'a', subject },
  convention: { path: 'standard/sync/uns-convention.json', json: { worlds: { it: { categories: ['business'] } } } },
  profiles: [prof('PM', 'machine'), prof('PL', 'equipment'), prof('PB', 'business')], payloads: [], problems: [],
  sites: [{ name: 's', instances: [inst('m1', 'PM'), inst('m2', 'PM'), inst('cell', 'PL'), inst('area')],
    sources: [{ path: 'sites/s/sources/a.json', sourceId: 'a', json: { profileRef: 'PB' } }, { path: 'sites/s/sources/b.json', sourceId: 'b', json: { profileRef: 'PB' } },
      { path: 'sites/s/sources/opcua/ot1.json', sourceId: 'ot1', json: { profileRef: 'PM', instanceRef: 'm1' } }, { path: 'sites/s/sources/x.json', sourceId: 'x', json: {} }],
    files: [{ path: 'sites/s/connections/c1.json', json: { connectionId: 'c1', server: 'nats://h1:4222' } },
      { path: 'sites/s/connections/c2.json', json: { connectionId: 'c2', broker: 'mqtt://h2:1883' } },
      { path: 'sites/s/other/x.json', json: { connectionId: 'x', server: 'nats://h9:1' } }] }],
});
const m = M();
const rec = (sourceId: string): Resolution => ({ kind: 'record', source: m.sites[0]!.sources.find((s) => s.sourceId === sourceId)!, entity: 'e', eventType: 'created', id: '1' });
const prop = (id: string): Resolution => ({ kind: 'property', instance: m.sites[0]!.instances.find((i) => i.id === id)!, profile: m.profiles[0]!, property: { name: 'x' }, deliveryMatches: true });

test('nothing missing → no gaps at all; an empty list is never a gap', () => {
  const topics: ObservedTopic[] = [{ topic: 'b.a', resolution: rec('a'), lastValue: 1 }, { topic: 'b.b', resolution: rec('b'), lastValue: 1 },
    { topic: 'f.m1', resolution: prop('m1'), lastValue: 1 }, { topic: 'f.m2', resolution: prop('m2'), lastValue: 1 }];
  assert.deepEqual(modelGaps({ model: m, site: 's', topics, connectedUrl: 'nats://h1:4222' }), []);
  assert.deepEqual(modelGaps({ model: m, site: 's', topics }), [], 'no connected URL → no connection gap');
});

test('each gap with its severity, title, evidence and items, in this order', () => {
  const topics: ObservedTopic[] = [
    { topic: 'b.a', resolution: rec('a'), lastValue: 1 },
    { topic: 'f.m2', resolution: prop('m2') },
    { topic: 'z.q', resolution: { kind: 'unknown', reason: 'matches no subject pattern of the model' }, lastValue: 1 },
    { topic: 'f.m2.zz', resolution: { kind: 'unknown', reason: 'zz is no property', instance: m.sites[0]!.instances[1]! } },
    { topic: 'f.m2.dev', resolution: { kind: 'decision', instance: m.sites[0]!.instances[1]!, profile: m.profiles[0]!, constraint: { name: 'r' } }, lastValue: { releaseVersion: '1.0.0' } },
    { topic: 'f.m2.dev2', resolution: { kind: 'decision', instance: m.sites[0]!.instances[1]!, profile: m.profiles[0]!, constraint: { name: 'r2' } }, lastValue: { releaseVersion: 'unsac/2.0.0' } },
  ];
  const model = { ...M('unsac: change #45 · undefined'), problems: [{ path: 'standard/x.json', message: 'not JSON: y' }] };
  const gaps = modelGaps({ model, site: 's', topics, connectedUrl: 'tls://h0:4222/path' });
  assert.deepEqual(gaps, [
    { kind: 'silent-sources', severity: 'break', title: '1 of 2 IT sources send nothing', evidence: ['git sites/s/sources (2 IT)', 'broker: 1 sending'], items: ['b'] },
    // PIN MOVED 0.2.19 (opt-b3, oracle author, 18.11.2026): ot1 now names its machine (instanceRef m1) — only m1 has a source and is silent;
    // m2 has none but sends, so it is in neither list (r0219-silent-machines-source G3)
    { kind: 'silent-machines', severity: 'break', title: '1 of 1 machines with a source send nothing', evidence: ['git sites/s/instances + sources (1 machines with a source)', 'broker: 0 sending'], items: ['m1'] },
    { kind: 'unknown-topics', severity: 'mismatch', title: '2 topics the model does not know', evidence: ['broker topics', `git ${model.tag.name}`], items: ['f.m2.zz — zz is no property', 'z.q — matches no subject pattern of the model'] },
    { kind: 'not-json', severity: 'note', title: '2 topics whose last payload is not JSON', evidence: ['broker topics'], items: ['f.m2', 'f.m2.zz'] },
    { kind: 'connection', severity: 'mismatch', title: "the model's connections are not the broker connected to (h0:4222)", evidence: ['git sites/s/connections', 'this connection'], items: ['c1: nats://h1:4222', 'c2: mqtt://h2:1883'] },
    { kind: 'release-title', severity: 'note', title: 'release unsac/2.0.0 has no title', evidence: ['git tag unsac/2.0.0 (abcdef1)'], items: ['unsac: change #45 · undefined'] },
    { kind: 'release-format', severity: 'note', title: 'rule results name their release in two formats', evidence: ['broker DeviationResult.releaseVersion'], items: ['1.0.0', 'unsac/2.0.0'] },
    { kind: 'model-problems', severity: 'note', title: '1 model files the Explorer could not use', evidence: [`git ${model.tag.name}`], items: ['standard/x.json: not JSON: y'] },
  ]);
});

test('connection: a model address equal to the connected host:port means no gap, whatever the scheme; release formats need both forms', () => {
  assert.equal(modelGaps({ model: m, site: 's', topics: [], connectedUrl: 'tls://h2:1883' }).find((g) => g.kind === 'connection'), undefined);
  const only = (rv: string): ObservedTopic => ({ topic: rv, resolution: { kind: 'decision', instance: m.sites[0]!.instances[1]!, profile: m.profiles[0]!, constraint: { name: 'r' } }, lastValue: { releaseVersion: rv } });
  assert.equal(modelGaps({ model: m, site: 's', topics: [only('1.0.0'), only('2.0.0')] }).find((g) => g.kind === 'release-format'), undefined, 'only bare versions');
  assert.equal(modelGaps({ model: m, site: 's', topics: [only('unsac/1.0.0')] }).find((g) => g.kind === 'release-format'), undefined, 'only tag names');
  assert.deepEqual(modelGaps({ model: m, site: 'nowhere', topics: [] }).map((g) => g.kind), [], 'an unknown site: nothing to compare');
});

test('IT sources: only those whose profile category is in the convention\'s IT world; no convention → none', () => {
  const noConv = { ...m, convention: undefined };
  assert.equal(modelGaps({ model: noConv, site: 's', topics: [] }).find((g) => g.kind === 'silent-sources'), undefined);
  assert.deepEqual(modelGaps({ model: m, site: 's', topics: [] }).find((g) => g.kind === 'silent-sources')?.items, ['a', 'b'], 'not ot1 (machine), not x (no profile)');
});

test('platform subjects: a first level "unsac" (NATS) or "unsac" before a slash (MQTT) is never an unknown topic', () => {
  const u = (topic: string): ObservedTopic => ({ topic, resolution: { kind: 'unknown', reason: 'matches no subject pattern of the model' }, lastValue: 1 });
  const g = modelGaps({ model: m, site: 's', topics: [u('unsac.receipt.edge-1'), u('unsac/feedback/x'), u('unsacx.a'), u('a.unsac.b')] }).find((x) => x.kind === 'unknown-topics');
  assert.deepEqual(g?.items, ['a.unsac.b — matches no subject pattern of the model', 'unsacx.a — matches no subject pattern of the model']);
  assert.equal(modelGaps({ model: m, site: 's', topics: [u('unsac.receipt.edge-1')] }).find((x) => x.kind === 'unknown-topics'), undefined);
});
