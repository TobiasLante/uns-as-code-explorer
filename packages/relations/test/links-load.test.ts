// UX-F2 oracle (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses from the broker). Follow only sees the records the app
// has loaded — on the demo broker a share of 160,000 customer orders, so Follow found the order of 681 of 2,188 final inspection lots
// although every one exists there. A link that is not found says WHERE its target would come from (loadFrom: the sources of the
// target's contract node), so Follow can ask the broker for that one record by its id. Real model core600 @dcf73d8, hand-made records.
// - declared (edge, relationship, target): the nodes the model names (a targetIdProp: the nodes with that key)
// - by value: the nodes whose key the field's name ends with (sales_order_ref → order_no, parent_inspection_lot_ref → lot_no) — not
//   every key of the contract: that would be a question per source for every unknown value
// - never: a found link, an empty value, a target outside the model, a plant instance (element_id), a link IN (who points here is no id)
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';
import type { Link } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-links-load-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core600-dcf73d8'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const add = (idx: RecordIndex, sourceId: string, id: string, data: JsonObject) => idx.add({ topic: `t.${sourceId}.${id}`, sourceId, eventType: 'created', id, value: { data } as never, receivedAt: 1 });
const one = (ls: Link[], dir: 'out' | 'in', field: string) => {
  const hit = ls.filter((l) => l.direction === dir && l.field === field);
  assert.equal(hit.length, 1, `${dir} ${field}: ${hit.length} links (${JSON.stringify(ls.map((l) => [l.direction, l.field, l.basis]))})`);
  return hit[0]!;
};
const withRef = (edit: (m: Model) => void): Model => { const m = structuredClone(model) as Model; edit(m); return m; };
const prop = (m: Model, profileId: string, name: string) => m.profiles.find((p) => p.profileId === profileId)!.properties.find((p) => p.name === name)! as unknown as JsonObject;

test('a production order alone: each missing target names the source it would come from', () => {
  const idx = createRecordIndex(model, 'werk1');
  add(idx, 'erp-production-orders', 'PO-1', { production_order_no: 'PO-1', sales_order_ref: 'CO-9', article_ref: 'A-9', department_ref: 'SG', operations_definition_ref: 'OD-9' });
  const ls = linksOf(idx.get('erp-production-orders', 'PO-1')!, idx, model, 'werk1');
  const so = one(ls, 'out', 'sales_order_ref');
  assert.deepEqual([so.basis, so.found, so.loadFrom], ['value', false, ['erp-customer-orders']], 'sales_order_ref ends with order → order_no (CustomerOrder)');
  assert.deepEqual(one(ls, 'out', 'article_ref').loadFrom, ['sim-v5-erp-articles']);
  const od = one(ls, 'out', 'operations_definition_ref');
  assert.deepEqual([od.basis, od.loadFrom], ['relationship', ['erp-operations-definitions']], 'the relationship\'s targetIdProp names the node');
  assert.equal(one(ls, 'out', 'department_ref').loadFrom, undefined, 'no key ends like department: not asked everywhere');
});

test('found, empty, outside the model, a plant instance, a link in: nothing to load', () => {
  const site = model.sites.find((x) => x.name === 'werk1')!;
  const machine = site.instances.find((i) => model.profiles.find((p) => p.profileId === i['class'])?.json['category'] === 'machine')!;
  const m = withRef((m) => {
    prop(m, 'SMProfile-ProductionOrder', 'machine_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['Machine'] };
    prop(m, 'SMProfile-Article', 'plm_part_ref')['refStatus'] = { kind: 'refOnly', reason: 't', external: { system: 'PLM', object: 'Part', key: 'number' } };
  });
  const idx = createRecordIndex(m, 'werk1');
  add(idx, 'erp-customer-orders', 'CO-1', { order_no: 'CO-1' });
  add(idx, 'erp-production-orders', 'PO-1', { production_order_no: 'PO-1', sales_order_ref: 'CO-1', article_ref: '', machine_ref: 'no-such-machine' });
  add(idx, 'erp-production-orders', 'PO-2', { production_order_no: 'PO-2', machine_ref: machine.id });
  add(idx, 'sim-v5-erp-articles', 'A-1', { article_no: 'A-1', plm_part_ref: 'P-100' });
  add(idx, 'sim-v5-qms-inspections', 'I-1', { lot_no: 'I-1', order_ref: 'PO-1' });
  const ls = linksOf(idx.get('erp-production-orders', 'PO-1')!, idx, m, 'werk1');
  const so = one(ls, 'out', 'sales_order_ref');
  assert.deepEqual([so.found, so.loadFrom], [true, undefined], 'found');
  assert.deepEqual([one(ls, 'out', 'article_ref').value, one(ls, 'out', 'article_ref').loadFrom], ['', undefined], 'empty value');
  const mr = one(ls, 'out', 'machine_ref');
  assert.deepEqual([mr.targetIdProp, mr.found, mr.loadFrom], ['element_id', false, undefined], 'a machine is a plant instance, no record');
  assert.equal(one(linksOf(idx.get('sim-v5-erp-articles', 'A-1')!, idx, m, 'werk1'), 'out', 'plm_part_ref').loadFrom, undefined, 'external');
  assert.ok(ls.filter((l) => l.direction === 'in').every((l) => l.loadFrom === undefined), 'a link in carries no id to load');
});

test('a declared target (refStatus / contract.refTargets) not loaded: its node\'s sources; targetBy narrows to the named node', () => {
  const m = withRef((m) => {
    prop(m, 'SMProfile-ProductionOrder', 'sales_order_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['CustomerOrder'] };
    prop(m, 'SMProfile-ProductionOrder', 'department_ref')['refStatus'] = { kind: 'refOnly', reason: 't', targets: ['CustomerOrder', 'Article'], targetBy: 'department_kind' };
  });
  const idx = createRecordIndex(m, 'werk1');
  add(idx, 'erp-production-orders', 'PO-1', { production_order_no: 'PO-1', sales_order_ref: 'CO-9', department_ref: 'A-9', department_kind: 'Article' });
  const ls = linksOf(idx.get('erp-production-orders', 'PO-1')!, idx, m, 'werk1');
  // SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision: a refOnly target is a value reference, MCP F11): basis 'reference'
  assert.deepEqual([one(ls, 'out', 'sales_order_ref').basis, one(ls, 'out', 'sales_order_ref').loadFrom], ['reference', ['erp-customer-orders']]);
  assert.deepEqual(one(ls, 'out', 'department_ref').loadFrom, ['sim-v5-erp-articles']);
});
