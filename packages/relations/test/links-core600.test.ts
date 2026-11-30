// UX-F1 oracle (0.2.13, owner 11.11.2026: "bei Follow gibt es nicht so wirklich eine Verknüpfung der verschiedenen Daten"; decided:
// both directions, and a match found only by value is shown, marked). Real model core600 @dcf73d8, hand-made records.
// Every link names its BASIS: edge (the source declares it), relationship (a relationship of the profile, carried by the field that
// names its targetIdProp), target (a Link with refStatus.target {node, key}), value (no target in the model — the value is the key of
// records of another kind). A field the model explains is never also listed as a value link.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex, BusinessRecord } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';
import type { Link } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-links600-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core600-dcf73d8'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const RECS: [string, string, JsonObject][] = [
  ['erp-production-orders', 'PO-1', { production_order_no: 'PO-1', sales_order_ref: 'CO-1', article_ref: 'A-1', department_ref: 'SG', operations_definition_ref: 'OD-9' }],
  ['erp-customer-orders', 'CO-1', { order_no: 'CO-1' }],
  ['sim-v5-erp-articles', 'A-1', { article_no: 'A-1' }],
  ['erp-bde-confirmations', 'B-1', { confirmation_no: 'B-1', production_order_no: 'PO-1' }],
  ['erp-workorders', 'W-1', { workorder_no: 'W-1', production_order_ref: 'PO-1' }],
  ['erp-material-lots', 'L-1', { material_lot_no: 'L-1', workorder_ref: 'PO-1', article_ref: 'A-1', job_order_ref: 'J-1', location_ref: 'LOC-9', quant_ref: 'Q-9' }],
  ['sim-v5-qms-inspections', 'I-1', { lot_no: 'I-1', order_ref: 'PO-1' }],
];
function index(m: Model): RecordIndex {
  const idx = createRecordIndex(m, 'werk1');
  for (const [sourceId, id, data] of RECS) idx.add({ topic: `t.${sourceId}.${id}`, sourceId, eventType: 'created', id, value: { data } as never, receivedAt: 1 });
  return idx;
}
const rec = (idx: RecordIndex, s: string, id: string) => idx.get(s, id)!;
const one = (ls: Link[], dir: 'out' | 'in', field: string, sourceId?: string) => {
  const hit = ls.filter((l) => l.direction === dir && l.field === field && (sourceId === undefined || l.records.some((r) => r.sourceId === sourceId)));
  assert.equal(hit.length, 1, `${dir} ${field}${sourceId ? ' ← ' + sourceId : ''}: ${hit.length} links (${JSON.stringify(ls.map((l) => [l.direction, l.field, l.basis]))})`);
  return hit[0]!;
};
const ids = (rs: BusinessRecord[]) => rs.map((r) => `${r.sourceId}/${r.id}`);

test('a production order, out: refOnly links without a target are value links; a profile relationship carried by its field', () => {
  const idx = index(model);
  const ls = linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, model, 'werk1');
  const so = one(ls, 'out', 'sales_order_ref');
  assert.deepEqual([so.basis, so.found, so.targetIdProp, ids(so.records)], ['value', true, 'order_no', ['erp-customer-orders/CO-1']]);
  const art = one(ls, 'out', 'article_ref');
  assert.deepEqual([art.basis, art.found, ids(art.records)], ['value', true, ['sim-v5-erp-articles/A-1']]);
  const dep = one(ls, 'out', 'department_ref');
  assert.deepEqual([dep.basis, dep.found, dep.targetIdProp], ['value', false, '']);
  const od = one(ls, 'out', 'operations_definition_ref');
  assert.deepEqual([od.basis, od.relation, od.targetIdProp, od.found], ['relationship', 'FOR_OPERATIONS_DEFINITION', 'operations_definition_no', false]);
});

test('a production order, in: edges of other sources, and their refOnly fields holding its number (by value)', () => {
  const idx = index(model);
  const ls = linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, model, 'werk1');
  const bde = one(ls, 'in', 'production_order_no', 'erp-bde-confirmations');
  assert.deepEqual([bde.basis, bde.relation, ids(bde.records)], ['edge', 'RESPONDS_TO', ['erp-bde-confirmations/B-1']]);
  const wo = one(ls, 'in', 'production_order_ref', 'erp-workorders');
  assert.deepEqual([wo.basis, wo.relation], ['edge', 'FOR_OPERATIONS_REQUEST']);
  const lot = one(ls, 'in', 'workorder_ref', 'erp-material-lots');
  assert.deepEqual([lot.basis, lot.relation, lot.targetIdProp, ids(lot.records)], ['value', 'field', 'production_order_no', ['erp-material-lots/L-1']]);
  const qm = one(ls, 'in', 'order_ref', 'sim-v5-qms-inspections');
  assert.deepEqual([qm.basis, ids(qm.records)], ['value', ['sim-v5-qms-inspections/I-1']]);
});

test('a material lot: its edges once (not again as relationship or value), an edge declared "in" read backwards', () => {
  const idx = index(model);
  const ls = linksOf(rec(idx, 'erp-material-lots', 'L-1'), idx, model, 'werk1');
  const art = one(ls, 'out', 'article_ref');
  assert.deepEqual([art.basis, art.relation, ids(art.records)], ['edge', 'DEFINED_BY', ['sim-v5-erp-articles/A-1']]);
  const jo = one(ls, 'out', 'job_order_ref');
  assert.deepEqual([jo.basis, jo.relation, jo.reverse], ['edge', 'REQUIRES_MATERIAL', true], 'JobOrder REQUIRES_MATERIAL this lot');
  const loc = one(ls, 'out', 'location_ref');
  assert.deepEqual([loc.basis, loc.found], ['edge', false]);
  const q = one(ls, 'out', 'quant_ref');
  assert.deepEqual([q.basis, q.relation, q.targetIdProp], ['relationship', 'MADE_UP_OF', 'quant_no']);
  const wr = one(ls, 'out', 'workorder_ref');
  assert.deepEqual([wr.basis, ids(wr.records)], ['value', ['erp-production-orders/PO-1']], 'workorder_ref holds a production order number');
});

// UX-F1b (0.2.13): the form of reference targets agreed with the 0.7.x session (owner 11.11.2026, comes with 0.7.2 / standard 7.2.0):
// contract.refTargets["<Node>.<property>"] = { targets: [{ node, key }], targetBy?, external?, relationship?, direction? } first, else
// SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: „A declared refOnly target is a value reference, never a relation“, MCP F11):
// a refStatus / refTargets of kind refOnly gives basis 'reference'; kind edge keeps basis 'target'.
// refStatus on the property { kind: edge|key|refOnly, relationship?, direction? (in = the edge runs target → owner), targets: [<Node>],
// targetBy? (the property whose value IS the node name), external? { system, object, key } }. The key of a target is the key of its
// contract node; an abstract target stands for its concrete nodes (parentType).
const withRef = (edit: (m: Model) => void): Model => { const m = structuredClone(model) as Model; edit(m); return m; };
const prop = (m: Model, profileId: string, name: string) => m.profiles.find((p) => p.profileId === profileId)!.properties.find((p) => p.name === name)! as unknown as JsonObject;

test('refStatus.targets on the property: followed by the model (basis target), the key from the contract node', () => {
  const m = withRef((m) => { prop(m, 'SMProfile-ProductionOrder', 'sales_order_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['CustomerOrder'] }; });
  const idx = index(m);
  const out = one(linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, m, 'werk1'), 'out', 'sales_order_ref');
  assert.deepEqual([out.basis, out.relation, out.targetIdProp, ids(out.records)], ['reference', 'field', 'order_no', ['erp-customer-orders/CO-1']]);
});

test('contract.refTargets (key "<Node>.<property>") comes first; the other side gets the link as IN, basis target', () => {
  const m = withRef((m) => {
    (m.contract!.json as JsonObject)['refTargets'] = { 'MaterialLot.workorder_ref': { targets: [{ node: 'ProductionOrder', key: 'production_order_no' }] } };
    prop(m, 'SMProfile-MaterialLot', 'workorder_ref')['refStatus'] = { kind: 'refOnly', reason: 'the contract wins', targets: ['CustomerOrder'] };
  });
  const idx = index(m);
  const lot = one(linksOf(rec(idx, 'erp-material-lots', 'L-1'), idx, m, 'werk1'), 'out', 'workorder_ref');
  assert.deepEqual([lot.basis, lot.targetIdProp, ids(lot.records)], ['target', 'production_order_no', ['erp-production-orders/PO-1']]);
  const inn = one(linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, m, 'werk1'), 'in', 'workorder_ref', 'erp-material-lots');
  assert.deepEqual([inn.basis, inn.targetIdProp], ['target', 'production_order_no']);
});

test('kind edge with a relationship and direction in: the relation named, read backwards (reverse)', () => {
  const m = withRef((m) => { prop(m, 'SMProfile-InspectionLot', 'order_ref')['refStatus'] = { kind: 'edge', relationship: 'TESTS', direction: 'in', targets: ['ProductionOrder'] }; });
  const idx = index(m);
  const q = one(linksOf(rec(idx, 'sim-v5-qms-inspections', 'I-1'), idx, m, 'werk1'), 'out', 'order_ref');
  assert.deepEqual([q.basis, q.relation, q.reverse, ids(q.records)], ['target', 'TESTS', true, ['erp-production-orders/PO-1']]);
  const inn = one(linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, m, 'werk1'), 'in', 'order_ref', 'sim-v5-qms-inspections');
  assert.deepEqual([inn.basis, inn.relation, inn.reverse], ['target', 'TESTS', true]);
});

test('an abstract target stands for its concrete nodes: Machine → the machine instances (element_id)', () => {
  const site = model.sites.find((x) => x.name === 'werk1')!;
  const machine = site.instances.find((i) => model.profiles.find((p) => p.profileId === i['class'])?.json['category'] === 'machine')!;
  const m = withRef((m) => { prop(m, 'SMProfile-ProductionOrder', 'machine_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['Machine'] }; });
  const idx = createRecordIndex(m, 'werk1');
  idx.add({ topic: 't', sourceId: 'erp-production-orders', eventType: 'created', id: 'PO-7', value: { data: { production_order_no: 'PO-7', machine_ref: machine.id } } as never, receivedAt: 1 });
  const l = one(linksOf(idx.get('erp-production-orders', 'PO-7')!, idx, m, 'werk1'), 'out', 'machine_ref');
  assert.deepEqual([l.basis, l.targetIdProp, l.instances.map((i) => i.id)], ['reference', 'element_id', [machine.id]]);
});

test('targetBy: the value of that property names the node (polymorph); external: a target outside the model, not looked up', () => {
  const m = withRef((m) => {
    prop(m, 'SMProfile-ProductionOrder', 'department_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['CustomerOrder', 'Article'], targetBy: 'department_kind' };
    prop(m, 'SMProfile-Article', 'plm_part_ref')['refStatus'] = { kind: 'refOnly', reason: 't', external: { system: 'PLM', object: 'Part', key: 'number' } };
  });
  const idx = createRecordIndex(m, 'werk1');
  const add = (sourceId: string, id: string, data: JsonObject) => idx.add({ topic: 't', sourceId, eventType: 'created', id, value: { data } as never, receivedAt: 1 });
  add('sim-v5-erp-articles', 'A-1', { article_no: 'A-1', plm_part_ref: 'P-100' });
  add('erp-customer-orders', 'A-1', { order_no: 'A-1' });   // the same value as a customer order: targetBy decides
  add('erp-production-orders', 'PO-8', { production_order_no: 'PO-8', department_ref: 'A-1', department_kind: 'Article' });
  const d = one(linksOf(idx.get('erp-production-orders', 'PO-8')!, idx, m, 'werk1'), 'out', 'department_ref');
  assert.deepEqual([d.basis, d.targetIdProp, ids(d.records)], ['reference', 'article_no', ['sim-v5-erp-articles/A-1']]);
  const x = one(linksOf(idx.get('sim-v5-erp-articles', 'A-1')!, idx, m, 'werk1'), 'out', 'plm_part_ref');
  assert.deepEqual([x.basis, x.found, x.external], ['reference', false, 'PLM Part.number']);
});

test('the record\'s own key never carries an outgoing relationship (a lot ASSEMBLED_FROM lots is not itself)', () => {
  const idx = index(model);
  const ls = linksOf(rec(idx, 'erp-material-lots', 'L-1'), idx, model, 'werk1');
  assert.ok(!ls.some((l) => l.direction === 'out' && l.field === 'material_lot_no'), JSON.stringify(ls.filter((l) => l.field === 'material_lot_no').map((l) => [l.relation, l.basis])));
  const po = linksOf(rec(idx, 'erp-production-orders', 'PO-1'), idx, model, 'werk1');
  assert.ok(!po.some((l) => l.direction === 'out' && l.field === 'production_order_no'));
});
