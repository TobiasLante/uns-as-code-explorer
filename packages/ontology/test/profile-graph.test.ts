// UX-P16A oracle: profileGraph / profileIndex (packages/ontology/src/profile-graph.ts) — a profile as a card with what is around it:
// parent and children, contract relations out and in, the sources that feed it, its instances. The real model at unsac/10.3.0
// (expectations computed from its files, plus counts known from it) and a hand-made model for every rule.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Profile } from '@uns-explorer/model-git';
import { profileGraph, profileIndex } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-onto-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

type Edge = { type: string; from: string; to: string[] };
const nodesOf = (m: Model) => (m.contract!.json['nodes'] as Record<string, { profile?: unknown }>);
const edgesOf = (m: Model) => (m.contract!.json['edges'] as Edge[]);

test('real: the CNC machine — its parent, its 13 sources and 8 instances; the card from its file', () => {
  const g = profileGraph(model, 'werk1', 'SMProfile-CNC-Machine')!;
  const p = model.profiles.find((x) => x.profileId === 'SMProfile-CNC-Machine')!;
  assert.equal(g.card.profileId, p.profileId);
  assert.equal(g.card.version, p.json['version']);
  assert.equal(g.card.displayName, typeof p.json['displayName'] === 'string' ? p.json['displayName'] : p.profileId);
  assert.deepEqual(g.card.properties.map((x) => x.name), p.properties.map((x) => x.name));
  assert.deepEqual(g.card.constraints, p.constraints.map((c) => c.name));
  const sources = g.neighbors.filter((n) => n.kind === 'source');
  const instances = g.neighbors.filter((n) => n.kind === 'instance');
  assert.equal(sources.length, 13);
  assert.equal(instances.length, 8);
  const w = model.sites.find((s) => s.name === 'werk1')!;
  assert.deepEqual(sources.map((n) => n.label), w.sources.filter((s) => s.json['profileRef'] === p.profileId).map((s) => s.sourceId).sort());
  for (const n of sources) {
    const s = w.sources.find((x) => x.sourceId === n.label)!;
    const maps = Array.isArray(s.json['columnMappings']) ? s.json['columnMappings'] : Array.isArray(s.json['nodeMappings']) ? s.json['nodeMappings']
      : Array.isArray(s.json['dataItemMappings']) ? s.json['dataItemMappings'] : [];
    assert.deepEqual([n.relation, n.detail], ['feeds', `${s.json['sourceType']} · ${maps.length} mappings`], n.label);
  }
  assert.ok(sources.some((n) => n.detail?.startsWith('opcua ') && !n.detail.endsWith(' 0 mappings')), 'an OPC UA source with its node mappings');
  assert.ok(sources.some((n) => n.detail?.startsWith('mtconnect ') && !n.detail.endsWith(' 0 mappings')), 'UX-P16B: an MTConnect source with its data item mappings');
  assert.deepEqual(instances.map((n) => n.label), w.instances.filter((i) => i['class'] === p.profileId).map((i) => i.id).sort());
  // parentType "Machine" is a contract node label: the parent is that node's profile
  assert.equal(p.json['parentType'], 'Machine');
  const pid = nodesOf(model)['Machine']!.profile as string;
  const pp = model.profiles.find((x) => x.profileId === pid)!;
  assert.deepEqual(g.neighbors[0], { kind: 'parent', label: typeof pp.json['displayName'] === 'string' ? pp.json['displayName'] : pid, relation: 'is a', profileId: pid });
});

test('real: Machine — the contract relations out and in, every one from contract.json, in file order', () => {
  const g = profileGraph(model, 'werk1', 'SMProfile-Machine')!;
  const nodes = nodesOf(model);
  const mine = Object.keys(nodes).filter((l) => nodes[l]!.profile === 'SMProfile-Machine');
  assert.deepEqual(g.nodes, mine);
  const out = edgesOf(model).filter((e) => mine.includes(e.from)).flatMap((e) => e.to.map((t) => ({ kind: 'contract-out', label: t, relation: e.type, ...(typeof nodes[t]?.profile === 'string' ? { profileId: nodes[t]!.profile } : {}) })));
  const inn = edgesOf(model).filter((e) => !mine.includes(e.from) && e.to.some((t) => mine.includes(t)))
    .map((e) => ({ kind: 'contract-in', label: e.from, relation: e.type, ...(typeof nodes[e.from]?.profile === 'string' ? { profileId: nodes[e.from]!.profile } : {}) }));
  assert.equal(out.length, 4);
  assert.equal(inn.length, 51);
  assert.deepEqual(g.neighbors.filter((n) => n.kind === 'contract-out'), out);
  assert.deepEqual(g.neighbors.filter((n) => n.kind === 'contract-in'), inn);
  const kids = model.profiles.filter((x) => x.json['parentType'] === 'SMProfile-Machine' || mine.includes(x.json['parentType'] as string)).map((x) => x.profileId).sort();
  assert.ok(kids.includes('SMProfile-InjectionMoldingMachine'));
  assert.ok(kids.includes('SMProfile-CNC-Machine'));
  assert.deepEqual(g.neighbors.filter((n) => n.kind === 'child').map((n) => n.profileId), kids);
  const kinds = g.neighbors.map((n) => n.kind);
  assert.deepEqual(kinds, [...kinds].sort((a, b) => ['parent', 'child', 'contract-out', 'contract-in', 'source', 'instance'].indexOf(a) - ['parent', 'child', 'contract-out', 'contract-in', 'source', 'instance'].indexOf(b)), 'kind order');
  assert.equal(profileGraph(model, 'werk1', 'SMProfile-Nope'), undefined);
});

test('profileIndex: every profile, by category, then displayName, then profileId', () => {
  const ix = profileIndex(model);
  assert.equal(ix.length, model.profiles.length);
  const want = model.profiles.map((p) => ({ profileId: p.profileId, displayName: typeof p.json['displayName'] === 'string' ? p.json['displayName'] : p.profileId, category: typeof p.json['category'] === 'string' ? p.json['category'] : '' }))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : a.displayName < b.displayName ? -1 : a.displayName > b.displayName ? 1 : a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0));
  assert.deepEqual(ix, want);
  assert.ok(new Set(ix.map((x) => x.category)).size >= 3);
});

// hand-made
const P = (profileId: string, json: JsonObject, properties: JsonObject[] = [], constraints: JsonObject[] = []): Profile =>
  ({ path: `standard/profiles/${profileId}.json`, profileId, json: { profileId, ...json }, properties: properties as Profile['properties'], constraints: constraints as Profile['constraints'] });
const hand = (): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'standard/contract.json', json: {
    nodes: { Order: { profile: 'P-Order', key: 'order_no' }, Line: { profile: 'P-Line', key: 'line_no' }, Item: { profile: 'P-Line' }, Plant: { key: 'id' } },
    edges: [
      { type: 'PART_OF', from: 'Line', to: ['Order', 'Plant'], targetIdProp: ['order_no', 'id'] },
      { type: 'SELF', from: 'Item', to: ['Line'], targetIdProp: ['line_no'] },
      { type: 'FOR', from: 'Order', to: ['Line'], targetIdProp: ['line_no'] },
      { type: 'AT', from: 'Plant', to: ['Item'], targetIdProp: ['x'] },
    ] } },
  profiles: [
    P('P-Line', { version: '2.1.0', displayName: 'Order line', category: 'business', description: 'one line', parentType: 'P-Base',
      isa95: { objectModel: 'Operations Schedule', part: 2, level: 3 } },
      [{ name: 'line_no', dataType: 'String', required: true }, { name: 'qty', dataType: 'Double', unit: 'pcs', delivery: 'transactional' }, { name: 'raw', unit: 5 }],
      [{ name: 'qty_positive' }, { name: 'line_known' }]),
    P('P-Base', { displayName: 'Base thing', category: 'core' }),
    P('P-Order', { category: 'business' }),
    P('P-Sub2', { parentType: 'P-Line', displayName: 'B sub' }),
    P('P-Sub1', { parentType: 'Item', displayName: 'A sub', isa95: { objectModel: 'Equipment', equipmentLevel: 'Machine', part: '2' } }),
    P('P-Orphan', { parentType: 'P-Missing' }),
  ],
  sites: [{ name: 's', files: [],
    instances: [{ id: 'm2', partOf: null, file: 'i', class: 'P-Line', name: 'Two' }, { id: 'm1', partOf: null, file: 'i', class: 'P-Line' }, { id: 'x', partOf: null, file: 'i', class: 'P-Order' }],
    sources: [
      { path: 'b', sourceId: 'src-b', json: { sourceId: 'src-b', profileRef: 'P-Line', sourceType: 'rest', columnMappings: [{}, {}, {}] } },
      { path: 'a', sourceId: 'src-a', json: { sourceId: 'src-a', profileRef: 'P-Line', sourceType: 'opcua', nodeMappings: [{}, {}] } },
      { path: 'c', sourceId: 'src-c', json: { sourceId: 'src-c', profileRef: 'P-Line' } },
      { path: 'd', sourceId: 'src-d', json: { sourceId: 'src-d', profileRef: 'P-Order', sourceType: 'rest', columnMappings: [{}] } },
    ] }],
  payloads: [], problems: [],
});

test('hand-made: the card, and every kind of neighbour in its order (a self-relation counts once, as out; a child by id or by node label)', () => {
  const m = hand();
  assert.deepEqual(profileGraph(m, 's', 'P-Line'), {
    card: { profileId: 'P-Line', version: '2.1.0', displayName: 'Order line', category: 'business', description: 'one line',
      isa95: { objectModel: 'Operations Schedule', part: 2, level: '3' },
      properties: [{ name: 'line_no', dataType: 'String', required: true }, { name: 'qty', dataType: 'Double', unit: 'pcs', delivery: 'transactional', required: false }, { name: 'raw', dataType: '', required: false }],
      constraints: ['qty_positive', 'line_known'] },
    nodes: ['Line', 'Item'],
    neighbors: [
      { kind: 'parent', label: 'Base thing', relation: 'is a', profileId: 'P-Base' },
      { kind: 'child', label: 'A sub', relation: 'specialised by', profileId: 'P-Sub1' },
      { kind: 'child', label: 'B sub', relation: 'specialised by', profileId: 'P-Sub2' },
      { kind: 'contract-out', label: 'Order', relation: 'PART_OF', profileId: 'P-Order' },
      { kind: 'contract-out', label: 'Plant', relation: 'PART_OF' },
      { kind: 'contract-out', label: 'Line', relation: 'SELF', profileId: 'P-Line' },
      { kind: 'contract-in', label: 'Order', relation: 'FOR', profileId: 'P-Order' },
      { kind: 'contract-in', label: 'Plant', relation: 'AT' },
      { kind: 'source', label: 'src-a', relation: 'feeds', detail: 'opcua · 2 mappings' },
      { kind: 'source', label: 'src-b', relation: 'feeds', detail: 'rest · 3 mappings' },
      { kind: 'source', label: 'src-c', relation: 'feeds', detail: ' · 0 mappings' },
      { kind: 'instance', label: 'm1', relation: 'instance' },
      { kind: 'instance', label: 'm2', relation: 'instance', detail: 'Two' },
    ],
  });
});

test('hand-made: defaults, an isa95 level by name, a parent not in the model, no contract, an unknown site', () => {
  const m = hand();
  const sub = profileGraph(m, 's', 'P-Sub1')!;
  assert.deepEqual(sub.card, { profileId: 'P-Sub1', version: '', displayName: 'A sub', category: '', description: '', isa95: { objectModel: 'Equipment', level: 'Machine' }, properties: [], constraints: [] }, 'part "2" is no number');
  assert.deepEqual(sub.neighbors, [{ kind: 'parent', label: 'Order line', relation: 'is a', profileId: 'P-Line' }]);
  assert.deepEqual(profileGraph(m, 's', 'P-Orphan')!.neighbors, [{ kind: 'parent', label: 'P-Missing', relation: 'is a', profileId: 'P-Missing' }], 'the parent id when the parent is not in the model');
  const order = profileGraph(m, 's', 'P-Order')!;
  assert.equal(order.card.displayName, 'P-Order');
  assert.equal(order.card.isa95, undefined);
  assert.deepEqual(order.neighbors.filter((n) => n.kind === 'source' || n.kind === 'instance'), [
    { kind: 'source', label: 'src-d', relation: 'feeds', detail: 'rest · 1 mappings' }, { kind: 'instance', label: 'x', relation: 'instance' }]);
  const { contract: _c, ...noContract } = m;
  assert.deepEqual(profileGraph(noContract, 's', 'P-Line')!.nodes, []);
  assert.ok(!profileGraph(noContract, 's', 'P-Line')!.neighbors.some((n) => n.kind.startsWith('contract')));
  assert.ok(!profileGraph(m, 'nowhere', 'P-Line')!.neighbors.some((n) => n.kind === 'source' || n.kind === 'instance'), 'unknown site: no sources, no instances');
});
