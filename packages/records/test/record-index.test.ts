// UX-P8A oracle: createRecordIndex (packages/records/src/record-index.ts) over the business messages of both hub recordings with
// the real model at unsac/10.3.0, and hand-made cases for each rule. // per-recording
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '../src/index.ts';
import type { RecordInput } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-records-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

function inputs(d: string): RecordInput[] {
  return readFileSync(join(hubRoot, d, 'recording.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l) as { subject: string; data: string; time: string })
    .filter((r) => r.subject.startsWith('business.'))
    .map((r) => {
      const lv = r.subject.split('.');
      let value; try { value = JSON.parse(r.data); } catch { value = undefined; }
      return { topic: r.subject, sourceId: lv[2]!, eventType: lv[4]!, id: decodeURIComponent(lv[5]!), value, receivedAt: Date.parse(r.time) };
    });
}
const nodes = () => (model.contract!.json['nodes'] as Record<string, { key: string; profile: string }>);

for (const d of readdirSync(hubRoot).sort()) {
  test(`${d}: one record per source and id with its latest data, label and key from the contract; deviations are no records`, () => {
    const ins = inputs(d);
    const idx = createRecordIndex(model, 'werk1');
    for (const i of ins) idx.add(i);
    const states = ins.filter((i) => typeof i.value === 'object' && i.value !== null && typeof (i.value as JsonObject)['data'] === 'object');
    const latest = new Map<string, RecordInput>();
    for (const i of states) { const k = `${i.sourceId}\0${i.id}`; const p = latest.get(k); if (!p || i.receivedAt >= p.receivedAt) latest.set(k, i); }
    const all = idx.all();
    assert.equal(all.length, latest.size);
    assert.deepEqual(all.map((r) => `${r.sourceId}\0${r.id}`), [...latest.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    const w = model.sites.find((s) => s.name === 'werk1')!;
    for (const [k, i] of latest) {
      const r = idx.get(i.sourceId, i.id)!;
      assert.ok(r, k);
      assert.deepEqual(r.data, (i.value as JsonObject)['data']);
      assert.equal(r.receivedAt, i.receivedAt);
      const src = w.sources.find((s) => s.sourceId === i.sourceId)!;
      const label = Object.keys(nodes()).find((n) => nodes()[n]!.profile === src.json['profileRef']);
      assert.equal(r.label, label, k);
      assert.equal(r.key, label && nodes()[label]!.key, k);
      const kv = label ? (r.data[nodes()[label]!.key]) : undefined;
      assert.equal(r.keyValue, typeof kv === 'string' || typeof kv === 'number' ? String(kv) : i.id, k);
    }
    assert.ok(ins.some((i) => i.eventType.startsWith('deviation_')), 'the recording has deviations on records');
  });
}

test('after the hotfix: a job order is found by its key with the dot, a production order by its number', () => {
  const idx = createRecordIndex(model, 'werk1');
  for (const i of inputs(readdirSync(hubRoot).sort().at(-1)!)) idx.add(i);
  const jo = idx.all().filter((r) => r.label === 'JobOrder');
  assert.ok(jo.length >= 2);
  for (const r of jo) {
    assert.ok(r.keyValue.includes('.'), r.keyValue);
    assert.deepEqual(idx.byKey('job_order_no', r.keyValue).map((x) => x.id), [r.id]);
  }
  const po = idx.byKey('production_order_no', 'CO-2026-10-13-173246-6985');
  assert.deepEqual(po.map((r) => r.sourceId), ['erp-production-orders']);
  assert.deepEqual(idx.byKey('production_order_no', 'CO-0000-00-00-000000-0000'), []);
  assert.deepEqual(idx.byKey('no_such_key', 'CO-2026-10-13-173246-6985'), []);
});

test('newer wins, an older message changes nothing, a tie: the later add; deleted removes; no data → no record', () => {
  const idx = createRecordIndex(model, 'werk1');
  const v = (n: number) => ({ data: { production_order_no: 'P1', n } });
  const i = (eventType: string, value: RecordInput['value'], receivedAt: number): RecordInput => ({ topic: 't', sourceId: 'erp-production-orders', eventType, id: 'P1', value, receivedAt });
  assert.equal(idx.add(i('created', v(1), 100))?.data['n'], 1);
  assert.equal(idx.add(i('updated', v(2), 300))?.data['n'], 2);
  assert.equal(idx.add(i('updated', v(3), 200))?.data['n'], 2, 'an older message returns the current state');
  assert.equal(idx.get('erp-production-orders', 'P1')?.data['n'], 2);
  assert.equal(idx.add(i('updated', v(4), 300))?.data['n'], 4, 'equal time: the later add wins');
  assert.equal(idx.add(i('deviation_x', { value: 'raised' }, 400)), undefined);
  assert.equal(idx.add(i('updated', { data: [1] }, 400)), undefined, 'data must be an object');
  assert.equal(idx.add(i('updated', undefined, 400)), undefined, 'not decodable');
  assert.equal(idx.get('erp-production-orders', 'P1')?.data['n'], 4);
  assert.equal(idx.add(i('deleted', v(5), 500)), undefined);
  assert.equal(idx.get('erp-production-orders', 'P1'), undefined);
  assert.deepEqual(idx.all(), []);
});

test('an unknown source: no label, no key, keyValue is the id; byKey sorts by sourceId then id', () => {
  const idx = createRecordIndex(model, 'werk1');
  const r = idx.add({ topic: 't', sourceId: 'no-such-source', eventType: 'created', id: 'X9', value: { data: { a: 1 } }, receivedAt: 1 })!;
  assert.equal(r.label, undefined);
  assert.equal(r.key, undefined);
  assert.equal(r.keyValue, 'X9');
  for (const [s, id] of [['erp-workorders', 'B'], ['erp-production-orders', 'Z'], ['erp-production-orders', 'A']]) {
    idx.add({ topic: 't', sourceId: s!, eventType: 'created', id: id!, value: { data: { workorder_no: 'K', production_order_no: 'K' } }, receivedAt: 1 });
  }
  assert.deepEqual(idx.byKey('production_order_no', 'K').map((x) => `${x.sourceId}/${x.id}`), ['erp-production-orders/A', 'erp-production-orders/Z']);
  assert.deepEqual(idx.all().map((x) => x.sourceId), ['erp-production-orders', 'erp-production-orders', 'erp-workorders', 'no-such-source']);
  const numeric = idx.add({ topic: 't', sourceId: 'erp-production-orders', eventType: 'created', id: 'N', value: { data: { production_order_no: 42 } }, receivedAt: 1 })!;
  assert.equal(numeric.keyValue, '42');
  const missing = idx.add({ topic: 't', sourceId: 'erp-production-orders', eventType: 'created', id: 'M', value: { data: { other: 1 } }, receivedAt: 1 })!;
  assert.equal(missing.keyValue, 'M', 'no key in data → the id');
});
