// UX-P10B oracle: recordGaps (packages/gaps/src/record-gaps.ts) — the records of the hub recording after the hotfix on the real
// model (broken keys computed here with linksOf, unmapped edges from the source files, the recorded programs), and hand-made cases.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject, Source } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex } from '@uns-explorer/records';
import { linksOf } from '@uns-explorer/relations';
import { recordGaps } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let idx: RecordIndex;
let programs: string[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-rgaps-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  idx = createRecordIndex(model, 'werk1');
  const seen = new Set<string>();
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; data: string; time: string };
    if (r.subject.endsWith('.event.program_ref')) seen.add(String((JSON.parse(r.data) as JsonObject)['value']));
    if (!r.subject.startsWith('business.')) continue;
    const lv = r.subject.split('.');
    idx.add({ topic: r.subject, sourceId: lv[2]!, eventType: lv[4]!, id: decodeURIComponent(lv[5]!), value: JSON.parse(r.data), receivedAt: Date.parse(r.time) });
  }
  programs = [...seen];
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('real: broken keys grouped by source, relation, field and key, with counts and up to three sample values', () => {
  const gaps = recordGaps({ model, site: 'werk1', index: idx, programs });
  const g = gaps.find((x) => x.kind === 'broken-keys')!;
  const groups = new Map<string, { total: number; broken: Set<string>; n: number }>();
  for (const r of idx.all()) {
    for (const l of linksOf(r, idx, model, 'werk1')) {
      // 0.2.13: broken = what the model declares (edge, refStatus.target) — not a relationship carried by a field name, not a value match
      if (l.direction !== 'out' || (l.basis !== 'edge' && l.basis !== 'target') || l.problem !== undefined || l.value === '') continue;
      const k = `${r.sourceId} ${l.relation} ${l.field} → ${l.targetIdProp}`;
      const e = groups.get(k) ?? { total: 0, broken: new Set<string>(), n: 0 };
      e.total++; if (!l.found) { e.n++; e.broken.add(l.value); }
      groups.set(k, e);
    }
  }
  const want = [...groups].filter(([, e]) => e.n > 0).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, e]) => `${k}: ${e.n} of ${e.total} find nothing (${[...e.broken].sort().slice(0, 3).join(', ')})`);
  assert.ok(want.some((w) => w.startsWith('erp-job-orders REQUIRES_EQUIPMENT machine_ref → element_id')), 'the job orders name machines the model does not know');
  assert.deepEqual(g.items, want);
  assert.deepEqual([g.severity, g.title, g.evidence], ['break', `${want.length} relations whose key finds nothing`, ['git unsac/10.3.0 sources + contract', `broker records (${idx.all().length})`]]);
});

test('real: unmapped edges from the source files; programs without a recipe', () => {
  const gaps = recordGaps({ model, site: 'werk1', index: idx, programs });
  const um = gaps.find((x) => x.kind === 'unmapped-edges')!;
  assert.ok(um.items.includes('sites/werk1/sources/rest/erp-segment-responses.json: RESPONDS_TO — fkColumn operation_id has no column mapping'));
  assert.deepEqual([um.severity, um.title], ['mismatch', `${um.items.length} edges whose fkColumn has no column mapping`]);
  const pr = gaps.find((x) => x.kind === 'programs-without-recipe')!;
  assert.ok(programs.length >= 3);
  const recipes = model.sites.find((s) => s.name === 'werk1')!.files.filter((f) => f.path.startsWith('sites/werk1/recipes/') && f.json['parked'] !== true)
    .map((f) => (f.json['match'] as JsonObject | undefined)?.['article']);
  const without = [...new Set(programs)].sort().filter((p) => !recipes.includes(p));
  assert.ok(without.length >= 1 && without.length < programs.length);
  assert.deepEqual(pr, { kind: 'programs-without-recipe', severity: 'note', title: `${without.length} of ${new Set(programs).size} programs that ran have no recipe`,
    evidence: [`broker program values (${new Set(programs).size})`, 'git sites/werk1/recipes'], items: without });
  assert.deepEqual(gaps.map((x) => x.kind), ['broken-keys', 'unmapped-edges', 'programs-without-recipe'], 'this order');
});

// hand-made
const S = (sourceId: string, profileRef: string, columns: [string, string][], edges: JsonObject[]): Source =>
  ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, profileRef, columnMappings: columns.map(([column, smAttribute]) => ({ column, smAttribute })), edges } });
const M = (sources: Source[], recipes: JsonObject[] = []): Model => ({
  tag: { name: 'unsac/2.0.0', version: '2.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'standard/contract.json', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' }, Line: { key: 'line_no', profile: 'P-L' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', instances: [{ id: 'm1', partOf: null, file: 'i' }], sources,
    files: recipes.map((json, i) => ({ path: `sites/s/recipes/r${i}.json`, json })) }],
});

test('nothing broken, no unmapped edge, every program has a recipe → no gaps', () => {
  const m = M([S('orders', 'P-O', [['o', 'order_no']], []), S('lines', 'P-L', [['l', 'line_no'], ['o', 'order_ref']], [{ type: 'PART_OF', fkColumn: 'o', targetIdProp: 'order_no' }])],
    [{ match: { article: 'A' } }]);
  const i = createRecordIndex(m, 's');
  i.add({ topic: 't', sourceId: 'orders', eventType: 'created', id: 'O1', value: { data: { order_no: 'O1' } }, receivedAt: 1 });
  i.add({ topic: 't', sourceId: 'lines', eventType: 'created', id: 'L1', value: { data: { line_no: 'L1', order_ref: 'O1' } }, receivedAt: 1 });
  i.add({ topic: 't', sourceId: 'lines', eventType: 'created', id: 'L2', value: { data: { line_no: 'L2' } }, receivedAt: 1 });
  assert.deepEqual(recordGaps({ model: m, site: 's', index: i, programs: ['A', 'A'] }), []);
  assert.deepEqual(recordGaps({ model: m, site: 'nowhere', index: i, programs: ['B'] }), [], 'unknown site');
});

test('counts, at most three sorted sample values, a parked recipe does not count, unmapped edges even without records', () => {
  const m = M([S('orders', 'P-O', [['o', 'order_no']], []),
    S('lines', 'P-L', [['l', 'line_no'], ['o', 'order_ref'], ['m', 'machine_ref']],
      [{ type: 'PART_OF', fkColumn: 'o', targetIdProp: 'order_no' }, { type: 'RUNS_ON', fkColumn: 'm', targetIdProp: 'element_id' }, { type: 'GHOST', fkColumn: 'x', targetIdProp: 'order_no' }]),
    S('empty', 'P-L', [], [{ type: 'NONE', fkColumn: 'q', targetIdProp: 'order_no' }])],
    [{ match: { article: 'A' } }, { match: { article: 'B' }, parked: true }]);
  const i = createRecordIndex(m, 's');
  i.add({ topic: 't', sourceId: 'orders', eventType: 'created', id: 'O1', value: { data: { order_no: 'O1' } }, receivedAt: 1 });
  for (const [id, o, mach] of [['L1', 'O1', 'm1'], ['L2', 'O9', 'x9'], ['L3', 'O7', 'x9'], ['L4', 'O8', 'x1'], ['L5', 'O6', 'm1'], ['L6', undefined, undefined]] as const) {
    i.add({ topic: 't', sourceId: 'lines', eventType: 'created', id, value: { data: { line_no: id, ...(o ? { order_ref: o } : {}), ...(mach ? { machine_ref: mach } : {}) } }, receivedAt: 1 });
  }
  const gaps = recordGaps({ model: m, site: 's', index: i, programs: ['B', 'A', 'C', 'B'] });
  assert.deepEqual(gaps, [
    { kind: 'broken-keys', severity: 'break', title: '2 relations whose key finds nothing', evidence: ['git unsac/2.0.0 sources + contract', 'broker records (7)'],
      items: ['lines PART_OF order_ref → order_no: 4 of 5 find nothing (O6, O7, O8)', 'lines RUNS_ON machine_ref → element_id: 3 of 5 find nothing (x1, x9)'] },
    { kind: 'unmapped-edges', severity: 'mismatch', title: '2 edges whose fkColumn has no column mapping', evidence: ['git unsac/2.0.0 sources'],
      items: ['sites/s/sources/empty.json: NONE — fkColumn q has no column mapping', 'sites/s/sources/lines.json: GHOST — fkColumn x has no column mapping'] },
    { kind: 'programs-without-recipe', severity: 'note', title: '2 of 3 programs that ran have no recipe', evidence: ['broker program values (3)', 'git sites/s/recipes'], items: ['B', 'C'] },
  ]);
});

test('malformed source files (columnMappings or edges not an array, null entries) never throw', () => {
  const m = M([
    { path: 'sites/s/sources/a.json', sourceId: 'a', json: { sourceId: 'a', columnMappings: { o: 1 }, edges: [null, 'x', { type: 'T', fkColumn: 'f', targetIdProp: 'k' }] } },
    { path: 'sites/s/sources/b.json', sourceId: 'b', json: { sourceId: 'b', columnMappings: [null, 3], edges: 'none' } },
  ]);
  const g = recordGaps({ model: m, site: 's', index: createRecordIndex(m, 's'), programs: [] });
  assert.deepEqual(g.map((x) => [x.kind, x.items]), [['unmapped-edges', ['sites/s/sources/a.json: T — fkColumn f has no column mapping']]]);
});
