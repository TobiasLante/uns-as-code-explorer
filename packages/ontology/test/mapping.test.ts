// UX-P17A oracle: mappingIndex / coverage (packages/ontology/src/mapping.ts) — which source fills which profile with what, and
// which attributes no source fills. The real model at unsac/10.3.0 (18 IT sources, the OT sources with OPC UA nodes and MTConnect
// data items) and a hand-made model for every rule.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Profile, Source } from '@uns-explorer/model-git';
import { mappingIndex, coverage } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-map-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

// 0.2.8 UX-C6: a row also carries its code list (valueMap) and a fixed value (const, "= <value>", core 6.0.0)
const rowsOf = (list: unknown) => (Array.isArray(list) ? list : []).flatMap((m) => {
  const o = m as JsonObject;
  const fixed = typeof o['const'] === 'string' || typeof o['const'] === 'number' || typeof o['const'] === 'boolean' ? String(o['const']) : undefined;
  const col = [o['column'], o['opcuaNodeId'], o['dataItemId']].find((x) => typeof x === 'string') as string | undefined;
  const from = col ?? (fixed !== undefined ? `= ${fixed}` : undefined);
  if (from === undefined || typeof o['smAttribute'] !== 'string') return [];
  const vm = o['valueMap'];
  return [{ from, to: o['smAttribute'], ...(col === undefined && fixed !== undefined ? { const: fixed } : {}),
    ...(vm !== null && typeof vm === 'object' && !Array.isArray(vm) ? { values: Object.fromEntries(Object.entries(vm).map(([k, v]) => [k, String(v)])) } : {}) }];
});

test('real: 18 IT sources first, then the OT sources; every row from its file; an MTConnect source and its objects', () => {
  const ix = mappingIndex(model, 'werk1');
  const w = model.sites.find((s) => s.name === 'werk1')!;
  assert.equal(ix.length, w.sources.length);
  const it = ix.filter((x) => x.world === 'it');
  assert.equal(it.length, 18);
  assert.deepEqual(ix.map((x) => x.world), [...it.map(() => 'it'), ...ix.filter((x) => x.world === 'ot').map(() => 'ot')]);
  assert.deepEqual(it.map((x) => x.sourceId), [...it.map((x) => x.sourceId)].sort());
  const sgm = ix.find((x) => x.sourceId === 'opcua-sgm-004-processdata')!;
  assert.deepEqual([sgm.world, sgm.sourceType, sgm.instance, sgm.targets[0]!.profileId, sgm.targets[0]!.rows.length], ['ot', 'opcua', 'sgm-004', 'SMProfile-InjectionMoldingMachine', 75]);
  for (const m of ix) {
    const s = w.sources.find((x) => x.sourceId === m.sourceId)!;
    const main = Array.isArray(s.json['columnMappings']) ? s.json['columnMappings'] : Array.isArray(s.json['nodeMappings']) ? s.json['nodeMappings'] : s.json['dataItemMappings'];
    const p = model.profiles.find((x) => x.profileId === s.json['profileRef']);
    assert.deepEqual(m.targets[0]!.rows, rowsOf(main).map((r) => {
      const { from, to, ...rest } = r;
      return { from, to, known: p !== undefined && p.properties.some((q) => q.name === to), ...rest };
    }), m.sourceId);
  }
  const mtc = ix.find((x) => x.sourceId === 'mtconnect-cnc-01')!;
  const ms = w.sources.find((x) => x.sourceId === 'mtconnect-cnc-01')!;
  assert.ok(mtc.targets[0]!.rows.length > 0 && mtc.targets[0]!.rows.every((r) => r.from.startsWith('cnc-01-')), 'data item ids');
  const objs = (ms.json['objects'] as JsonObject[]).filter((o) => typeof o['profileRef'] === 'string');
  assert.deepEqual(mtc.targets.slice(1).map((t) => [t.profileId, t.rows.length]), objs.map((o) => [o['profileRef'], rowsOf(o['dataItemMappings'] ?? o['nodeMappings']).length]));
  const jo = ix.find((x) => x.sourceId === 'erp-job-orders')!;
  const js = w.sources.find((x) => x.sourceId === 'erp-job-orders')!;
  assert.deepEqual(jo.edges.map((e) => [e.type, e.column]), (js.json['edges'] as JsonObject[]).map((e) => [e['type'], e['fkColumn']]));
  assert.ok(jo.edges.every((e) => e.mapped === jo.targets[0]!.rows.some((r) => r.from === e.column)));
});

test('real: coverage — every profile a source fills, its mapped and unmapped attributes', () => {
  const cov = coverage(model, 'werk1');
  // the CNC machine: 16 of its 35 attributes have a source (the injection moulding machine has all 47)
  const imm = cov.find((c) => c.profileId === 'SMProfile-CNC-Machine')!;
  const p = model.profiles.find((x) => x.profileId === 'SMProfile-CNC-Machine')!;
  assert.deepEqual([imm.mapped.length, imm.properties], [16, 35]);
  assert.deepEqual(cov.find((c) => c.profileId === 'SMProfile-InjectionMoldingMachine')!.unmapped, []);
  const all = mappingIndex(model, 'werk1').flatMap((m) => m.targets.filter((t) => t.profileId === p.profileId).flatMap((t) => t.rows.map((r) => r.to)));
  assert.deepEqual(imm.mapped, p.properties.map((x) => x.name).filter((n) => all.includes(n)));
  assert.deepEqual(imm.unmapped, p.properties.map((x) => x.name).filter((n) => !all.includes(n)));
  assert.equal(imm.properties, p.properties.length);
  assert.deepEqual(imm.sources, mappingIndex(model, 'werk1').filter((m) => m.targets.some((t) => t.profileId === p.profileId)).map((m) => m.sourceId).sort());
  assert.deepEqual(cov.map((c) => c.profileName), [...cov.map((c) => c.profileName)].sort(), 'by profile name');
});

// hand-made
const P = (profileId: string, names: string[], json: JsonObject = {}): Profile =>
  ({ path: `p/${profileId}`, profileId, json: { profileId, ...json }, properties: names.map((name) => ({ name })), constraints: [] });
const S = (sourceId: string, json: JsonObject): Source => ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, ...json } });
const hand = (): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: { Order: { profile: 'P-Order' }, OrderAlias: { profile: 'P-Order' }, Seg: { profile: 'P-Seg' } } } },
  profiles: [P('P-Order', ['order_no', 'qty', 'machine_ref', 'note'], { displayName: 'Order' }), P('P-Mach', ['status', 'temp', 'speed']), P('P-Seg', ['qty_good', 'qty_scrap'], { displayName: 'Segment' })],
  sites: [{ name: 's', instances: [], files: [], sources: [
    S('orders', { sourceType: 'rest', profileRef: 'P-Order', instanceRef: 's',
      columnMappings: [{ column: 'ORDER_NO', smAttribute: 'order_no' }, { column: 'QTY', smAttribute: 'qty' }, { column: 'X', smAttribute: 'ghost' }, { column: 'NOATTR' }, { smAttribute: 'nocol' }, null],
      edges: [{ type: 'RUNS_ON', fkColumn: 'MACHINE', targetIdProp: 'element_id' }, { type: 'FOR', fkColumn: 'ORDER_NO', targetIdProp: 'order_no' }, { type: 'BAD' }] }),
    S('m1', { sourceType: 'opcua', profileRef: 'P-Mach', instanceRef: 'm1', nodeMappings: [{ opcuaNodeId: 'ns=1;s=S', smAttribute: 'status' }],
      objects: [{ profileRef: 'P-Seg', nodeMappings: [{ opcuaNodeId: 'ns=1;s=G', smAttribute: 'qty_good' }] }, { nodeMappings: [] }] }),
    S('m2', { sourceType: 'mtconnect', profileRef: 'P-Mach', dataItemMappings: [{ dataItemId: 'd-temp', smAttribute: 'temp' }, { dataItemId: 'd-status', smAttribute: 'status' }] }),
    S('lost', { profileRef: 'P-Gone', columnMappings: [{ column: 'A', smAttribute: 'a' }] }),
    S('bare', {}),
  ] }],
  payloads: [], problems: [],
});

test('hand-made: rows from columns, nodes and data items; unknown attributes; skipped entries; objects; edges', () => {
  assert.deepEqual(mappingIndex(hand(), 's'), [
    { sourceId: 'lost', path: 'sites/s/sources/lost.json', sourceType: '', world: 'it',
      targets: [{ profileId: 'P-Gone', profileName: 'P-Gone', nodes: [], rows: [{ from: 'A', to: 'a', known: false }] }], edges: [] },
    { sourceId: 'orders', path: 'sites/s/sources/orders.json', sourceType: 'rest', world: 'it', instance: 's',
      targets: [{ profileId: 'P-Order', profileName: 'Order', nodes: ['Order', 'OrderAlias'], rows: [
        { from: 'ORDER_NO', to: 'order_no', known: true }, { from: 'QTY', to: 'qty', known: true }, { from: 'X', to: 'ghost', known: false }] }],
      edges: [{ type: 'RUNS_ON', column: 'MACHINE', target: 'element_id', mapped: false }, { type: 'FOR', column: 'ORDER_NO', target: 'order_no', mapped: true }] },
    { sourceId: 'bare', path: 'sites/s/sources/bare.json', sourceType: '', world: 'ot', targets: [{ profileId: '', profileName: '', nodes: [], rows: [] }], edges: [] },
    { sourceId: 'm1', path: 'sites/s/sources/m1.json', sourceType: 'opcua', world: 'ot', instance: 'm1',
      targets: [{ profileId: 'P-Mach', profileName: 'P-Mach', nodes: [], rows: [{ from: 'ns=1;s=S', to: 'status', known: true }] },
        { profileId: 'P-Seg', profileName: 'Segment', nodes: ['Seg'], rows: [{ from: 'ns=1;s=G', to: 'qty_good', known: true }] }], edges: [] },
    { sourceId: 'm2', path: 'sites/s/sources/m2.json', sourceType: 'mtconnect', world: 'ot',
      targets: [{ profileId: 'P-Mach', profileName: 'P-Mach', nodes: [], rows: [{ from: 'd-temp', to: 'temp', known: true }, { from: 'd-status', to: 'status', known: true }] }], edges: [] },
  ]);
  assert.deepEqual(mappingIndex(hand(), 'nowhere'), []);
});

test('hand-made: coverage over every source and object; a profile not in the model; a source without profile is no entry', () => {
  assert.deepEqual(coverage(hand(), 's'), [
    { profileId: 'P-Order', profileName: 'Order', properties: 4, mapped: ['order_no', 'qty'], unmapped: ['machine_ref', 'note'], sources: ['orders'] },
    { profileId: 'P-Gone', profileName: 'P-Gone', properties: 0, mapped: [], unmapped: [], sources: ['lost'] },
    { profileId: 'P-Mach', profileName: 'P-Mach', properties: 3, mapped: ['status', 'temp'], unmapped: ['speed'], sources: ['m1', 'm2'] },
    { profileId: 'P-Seg', profileName: 'Segment', properties: 2, mapped: ['qty_good'], unmapped: ['qty_scrap'], sources: ['m1'] },
  ]);
});
