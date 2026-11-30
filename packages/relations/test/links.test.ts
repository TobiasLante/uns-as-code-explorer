// UX-P8B oracle: linksOf (packages/relations/src/links.ts) — the four recorded production orders on sgm-004 and their job orders,
// segments and bookings (real model unsac/10.3.0 + hub recording after the hotfix), and a hand-made model for each rule.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Source } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex, BusinessRecord } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let idx: RecordIndex;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-links-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  idx = createRecordIndex(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; data: string; time: string };
    if (!r.subject.startsWith('business.')) continue;
    const lv = r.subject.split('.');
    idx.add({ topic: r.subject, sourceId: lv[2]!, eventType: lv[4]!, id: decodeURIComponent(lv[5]!), value: JSON.parse(r.data), receivedAt: Date.parse(r.time) });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const src = (id: string) => model.sites.find((s) => s.name === 'werk1')!.sources.find((s) => s.sourceId === id)!;
const ids = (rs: BusinessRecord[]) => rs.map((r) => `${r.sourceId}/${r.id}`);

test('a production order: no edges of its own; article_ref resolves to its article; incoming bookings, segments, responses', () => {
  const pos = idx.all().filter((r) => r.label === 'ProductionOrder');
  assert.ok(pos.length >= 4, `${pos.length} production orders`);
  for (const po of pos) {
    const links = linksOf(po, idx, model, 'werk1');
    assert.ok(links.every((l) => !(l.direction === 'out' && l.basis === 'edge')), 'erp-production-orders declares no edges');
    const art = links.find((l) => l.field === 'article_ref')!;
    // 0.2.13 UX-F1: a Link the model gives no target is looked up by value (named key first) — basis "value"
    assert.deepEqual([art.basis, art.relation, art.direction, art.declaredIn], ['value', 'field', 'out', '']);
    if (art.found) assert.equal(art.targetIdProp, 'article_no');
    assert.equal(art.value, String(po.data['article_ref']));
    assert.deepEqual(ids(art.records), ids(idx.byKey('article_no', art.value)));
    const sales = links.find((l) => l.field === 'sales_order_ref')!;
    // 0.2.13 UX-F1: sales_order_ref names no key of the contract — looked up by value among every key (basis "value")
    assert.equal(sales.basis, 'value');
    if (!sales.found) assert.equal(sales.targetIdProp, '');
    const incoming = links.filter((l) => l.direction === 'in');
    for (const [sid, field] of [['erp-bde-confirmations', 'production_order_no'], ['erp-segment-requirements', 'production_order_ref'], ['erp-segment-responses', 'production_order_ref'], ['erp-operations-response', 'production_order_ref'], ['erp-workorders', 'production_order_ref']] as const) {
      const want = idx.all().filter((r) => r.sourceId === sid && String(r.data[field]) === po.keyValue);
      const got = incoming.filter((l) => l.declaredIn === src(sid).path && l.field === field);
      if (want.length === 0) { assert.equal(got.length, 0, `${po.id} ← ${sid}: no records, no link`); continue; }
      assert.equal(got.length, 1, `${po.id} ← ${sid}`);
      assert.deepEqual(ids(got[0]!.records), ids(want), `${po.id} ← ${sid}`);
      assert.equal(got[0]!.targetIdProp, 'production_order_no');
      assert.equal(got[0]!.value, po.keyValue);
    }
  }
  const linked = pos.flatMap((po) => linksOf(po, idx, model, 'werk1').filter((l) => l.direction === 'in' && l.declaredIn.endsWith('erp-bde-confirmations.json')));
  assert.ok(linked.length >= 3, 'bookings reach at least three of the orders');
});

test('a job order: PART_OF its workorder (found or not), REQUIRES_EQUIPMENT → the machine instance by id or code — sgm-04 is no instance', () => {
  const jos = idx.all().filter((r) => r.label === 'JobOrder');
  const w = model.sites.find((s) => s.name === 'werk1')!;
  let machineMiss = 0;
  for (const jo of jos) {
    const links = linksOf(jo, idx, model, 'werk1');
    const part = links.find((l) => l.relation === 'PART_OF' && l.direction === 'out')!;
    assert.deepEqual([part.field, part.targetIdProp, part.declaredIn], ['workorder_ref', 'workorder_no', src('erp-job-orders').path]);
    assert.deepEqual(ids(part.records), ids(idx.byKey('workorder_no', String(jo.data['workorder_ref']))));
    const eq = links.find((l) => l.relation === 'REQUIRES_EQUIPMENT')!;
    assert.equal(eq.field, 'machine_ref');
    assert.equal(eq.targetIdProp, 'element_id');
    const want = w.instances.filter((i) => i.id === jo.data['machine_ref'] || i['code'] === jo.data['machine_ref']);
    assert.deepEqual(eq.instances.map((i) => i.id), want.map((i) => i.id));
    assert.equal(eq.found, want.length > 0);
    if (!eq.found) machineMiss++;
  }
  assert.ok(machineMiss >= 1, 'at least one job order names a machine the model does not know (sgm-04 …)');
  assert.ok(jos.some((jo) => linksOf(jo, idx, model, 'werk1').find((l) => l.relation === 'PART_OF')!.found), 'a job order reaches its workorder');
});

test('a segment response: the edge on fkColumn operation_id has no column mapping — a problem, never found', () => {
  const sr = idx.all().find((r) => r.label === 'SegmentResponse')!;
  assert.ok(sr);
  const bad = linksOf(sr, idx, model, 'werk1').filter((l) => l.problem !== undefined);
  assert.deepEqual(bad.map((l) => [l.relation, l.field, l.found, l.problem]), [['RESPONDS_TO', 'operation_id', false, 'fkColumn operation_id has no column mapping']]);
});

// hand-made
const S = (sourceId: string, profileRef: string, columns: [string, string][], edges: JsonObject[]): Source =>
  ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, profileRef, columnMappings: columns.map(([column, smAttribute]) => ({ column, smAttribute })), edges } });
const M: Model = {
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'standard/contract.json', json: { nodes: {
    Order: { key: 'order_no', profile: 'P-O' }, Line: { key: 'line_no', profile: 'P-L' }, Article: { key: 'article_no', profile: 'P-A' },
    Customer: { key: 'customer_id', profile: 'P-C' }, Machine: { key: 'element_id', profile: 'P-M' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', files: [],
    instances: [{ id: 'm1', partOf: null, file: 'i', code: 'M-1' }, { id: 'm2', partOf: null, file: 'i' }],
    sources: [
      S('orders', 'P-O', [['ono', 'order_no'], ['art', 'article_ref'], ['cust', 'customer_ref'], ['foo', 'foo_ref']], []),
      S('lines', 'P-L', [['lno', 'line_no'], ['ord', 'order_ref'], ['mach', 'machine_ref'], ['art', 'article_ref']],
        [{ type: 'PART_OF', fkColumn: 'ord', targetIdProp: 'order_no' }, { type: 'RUNS_ON', fkColumn: 'mach', targetIdProp: 'element_id' }, { type: 'GHOST', fkColumn: 'nothere', targetIdProp: 'order_no' }]),
      S('articles', 'P-A', [['a', 'article_no']], []),
      S('customers', 'P-C', [['c', 'customer_id']], []),
    ] }],
};
function I() {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject) => i.add({ topic: `b.e.${sourceId}.x.created.${id}`, sourceId, eventType: 'created', id, value: { data }, receivedAt: 1 })!;
  return { i, add };
}

test('out edges in edge order with value, records / instances and found; a missing field is value "" and not found', () => {
  const { i, add } = I();
  add('orders', 'O1', { order_no: 'O1' });
  const l1 = add('lines', 'L1', { line_no: 'L1', order_ref: 'O1', machine_ref: 'M-1', article_ref: 'A9' });
  const l2 = add('lines', 'L2', { line_no: 'L2', machine_ref: 'm2' });
  const a = linksOf(l1, i, M, 's');
  assert.deepEqual(a.map((l) => [l.relation, l.direction, l.field, l.value, l.found]), [
    ['PART_OF', 'out', 'order_ref', 'O1', true], ['RUNS_ON', 'out', 'machine_ref', 'M-1', true], ['GHOST', 'out', 'nothere', '', false],
    ['field', 'out', 'article_ref', 'A9', false],
  ]);
  assert.deepEqual(a[1]!.instances.map((x) => x.id), ['m1'], 'by code');
  assert.deepEqual(a[1]!.records, []);
  assert.equal(a[2]!.problem, 'fkColumn nothere has no column mapping');
  assert.equal(a[0]!.problem, undefined);
  const b = linksOf(l2, i, M, 's');
  assert.deepEqual(b.map((l) => [l.relation, l.value, l.found]), [['PART_OF', '', false], ['RUNS_ON', 'm2', true], ['GHOST', '', false]]);
});

test('field references: stem of the field = stem of a contract key (_no / _id), first in node order; none → targetIdProp ""', () => {
  const { i, add } = I();
  add('articles', 'A1', { article_no: 'A1' });
  add('customers', 'C1', { customer_id: 'C1' });
  const o = add('orders', 'O1', { order_no: 'O1', article_ref: 'A1', customer_ref: 'C1', foo_ref: 'x', note: 'n' });
  const f = linksOf(o, i, M, 's').filter((l) => l.relation === 'field');
  assert.deepEqual(f.map((l) => [l.field, l.targetIdProp, ids(l.records).join(), l.found]), [
    ['article_ref', 'article_no', 'articles/A1', true], ['customer_ref', 'customer_id', 'customers/C1', true], ['foo_ref', '', '', false],
  ]);
  assert.ok(f.every((l) => l.declaredIn === '' && l.direction === 'out'));
  const lines = add('lines', 'L5', { line_no: 'L5', order_ref: 'O1', article_ref: 'A1' });
  assert.ok(!linksOf(lines, i, M, 's').some((l) => l.relation === 'field' && l.field === 'order_ref'), 'a field an edge uses is no field reference');
});

test('in links: other sources whose edge targets this record\'s key, only when records refer to it, in source order', () => {
  const { i, add } = I();
  const o = add('orders', 'O1', { order_no: 'O1' });
  add('orders', 'O2', { order_no: 'O2' });
  add('lines', 'L2', { line_no: 'L2', order_ref: 'O1' });
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O1' });
  add('lines', 'L3', { line_no: 'L3', order_ref: 'O2' });
  const ins = linksOf(o, i, M, 's').filter((l) => l.direction === 'in');
  assert.deepEqual(ins.map((l) => [l.relation, l.field, l.value, l.targetIdProp, ids(l.records).join(), l.declaredIn]), [
    ['PART_OF', 'order_ref', 'O1', 'order_no', 'lines/L1,lines/L2', 'sites/s/sources/lines.json'],
  ]);
  const lonely = add('orders', 'O3', { order_no: 'O3' });
  assert.deepEqual(linksOf(lonely, i, M, 's').filter((l) => l.direction === 'in'), []);
  const unknown = add('nosource', 'Z', { a: 1 });
  assert.deepEqual(linksOf(unknown, i, M, 's'), [], 'a record of an unknown source has no links');
});
