// R0215-FIRSTOF oracle (Explorer 0.2.15; UNSaC 0.7.2-d C14 — owner 14.11.2026 "du (claude) testest das": the Explorer against core 6.2.0 before
// 6.2.0 reaches next). Core 6.2.0 (R072D-C10, owner "Spezifischstes Objekt") gives a source edge `firstOf: [{ fkColumn, targetIdProp }, …]` (≥ 2
// alternatives in priority order) instead of fkColumn/targetIdProp: per record the FIRST alternative whose column is non-empty draws the ONE edge
// (the QMS inspection lot: TESTS the quant, else the lot, else the article). Explorer 0.2.14 skips every edge without a string fkColumn; on
// 6.2.0 an inspection lot then shows THREE TESTS links — one per reference property, from the profile's refStatus (basis 'target') — while the
// knowledge graph draws ONE: the Explorer contradicts the graph. Measured 14.11.2026 (IL-1: quant_ref, material_lot_ref, article_ref).
// Decision (0.2.15): every reader of source edges follows firstOf; the alternatives' fields are covered by the edge (no separate links).
//   relations (linksOf, out): ONE TESTS link per record — the first alternative with a value (its field, its targetIdProp, found when that
//     record is there); none has a value ⇒ one link on the FIRST alternative's field with value '' (as a plain edge whose field is empty)
//   relations (in): a lot is tested only by the inspection lots whose quant column is empty and whose lot column names it
//   ontology (mappingIndex): one edge row per alternative in priority order (type, column, target, mapped) with alternative 1, 2, 3
//   gaps (recordGaps, unmapped-edges): an alternative whose fkColumn has no column mapping is reported like a plain edge's
//   views (joinFields): an alternative whose targetIdProp is element_id is an edge join field like a plain edge's
// Real model: core 6.2.0 @9dff2d0 (fixtures/model/osf-schemas-core620-9dff2d0.bundle — one commit, the tree only), hand-made records.
import { test, before, after } from './model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import type { RecordIndex } from '@uns-explorer/records';
import { linksOf } from '@uns-explorer/relations';
import { mappingIndex } from '@uns-explorer/ontology';
import { recordGaps } from '@uns-explorer/gaps';
import { joinFields } from '@uns-explorer/views';

const root = join(import.meta.dirname, '..');
const SITE = 'werk1', QMS = 'sim-v5-qms-inspections';
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-first-of-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core620-9dff2d0.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core620-9dff2d0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const srcOf = (m: Model, sourceId: string) => m.sites.find((s) => s.name === SITE)!.sources.find((s) => s.sourceId === sourceId)!;
const maps = (m: Model, sourceId: string) => (srcOf(m, sourceId).json['columnMappings'] as JsonObject[]);
const fieldOf = (m: Model, sourceId: string, column: string) => String(maps(m, sourceId).find((c) => c['column'] === column)!['smAttribute']);
const idField = (m: Model, sourceId: string) => String(maps(m, sourceId).find((c) => c['isId'] === true)!['smAttribute']);
const testsEdge = (m: Model) => (srcOf(m, QMS).json['edges'] as JsonObject[]).find((e) => e['type'] === 'TESTS')!;
const alts = (m: Model) => testsEdge(m)['firstOf'] as JsonObject[];
const add = (idx: RecordIndex, sourceId: string, id: string, data: JsonObject) => idx.add({ topic: `t.${sourceId}.${id}`, sourceId, eventType: 'created', id, value: { data } as never, receivedAt: 1 });
// the targets the alternatives name, each as one record of the source that carries that key (found from the model, never a literal source id)
const keySource = (m: Model, key: string) => srcOf(m, (m.sites.find((s) => s.name === SITE)!.sources.find((s) => s.sourceId !== QMS && maps(m, s.sourceId)?.some?.((c) => c['isId'] === true && c['smAttribute'] === key)) ?? { sourceId: '' }).sourceId);
function indexWith(m: Model, lots: Array<[string, Record<string, string | null>]>): RecordIndex {
  const idx = createRecordIndex(m, SITE);
  const a = alts(m);
  for (const [k, v] of [[String(a[0]!['targetIdProp']), 'Q-1'], [String(a[1]!['targetIdProp']), 'ML-1'], [String(a[1]!['targetIdProp']), 'ML-2'], [String(a[2]!['targetIdProp']), 'A-3']] as const) {
    const s = keySource(m, k); add(idx, s.sourceId, v, { [k]: v });
  }
  for (const [id, cols] of lots) {
    const data: JsonObject = { [idField(m, QMS)]: id };
    for (const [col, v] of Object.entries(cols)) data[fieldOf(m, QMS, col)] = v as never;
    add(idx, QMS, id, data);
  }
  return idx;
}
const tests = (m: Model, idx: RecordIndex, id: string) => linksOf(idx.get(QMS, id)!, idx, m, SITE).filter((l) => l.direction === 'out' && l.relation === 'TESTS');

test('the fixture: the QMS source has ONE TESTS edge, a firstOf of three (quant, lot, article)', () => {
  assert.equal((srcOf(model, QMS).json['edges'] as JsonObject[]).filter((e) => e['type'] === 'TESTS').length, 1);
  assert.deepEqual(alts(model).map((x) => x['fkColumn']), ['quant_ref', 'material_lot_ref', 'article_no']);
  for (const x of alts(model)) assert.ok(keySource(model, String(x['targetIdProp'])).sourceId, `a source carries the key ${x['targetIdProp']}`);
});

test('relations out: one TESTS link to the first alternative with a value — quant, else lot, else article; none ⇒ one empty link', () => {
  const a = alts(model);
  const idx = indexWith(model, [['IL-1', { quant_ref: 'Q-1', material_lot_ref: 'ML-1', article_no: 'A-1' }], ['IL-2', { quant_ref: '', material_lot_ref: 'ML-2', article_no: 'A-2' }],
    ['IL-3', { quant_ref: null, material_lot_ref: null, article_no: 'A-3' }], ['IL-4', { quant_ref: null, material_lot_ref: '', article_no: '' }]]);
  const one = (id: string) => { const ls = tests(model, idx, id); assert.equal(ls.length, 1, `${id}: ${ls.length} TESTS links (${JSON.stringify(ls.map((l) => [l.field, l.value]))})`); return ls[0]!; };
  const l1 = one('IL-1'), l2 = one('IL-2'), l3 = one('IL-3'), l4 = one('IL-4');
  assert.deepEqual([l1.field, l1.value, l1.targetIdProp, l1.found], [fieldOf(model, QMS, 'quant_ref'), 'Q-1', String(a[0]!['targetIdProp']), true], 'IL-1 → the quant (not the lot, not the article)');
  assert.deepEqual([l2.field, l2.value, l2.targetIdProp, l2.found], [fieldOf(model, QMS, 'material_lot_ref'), 'ML-2', String(a[1]!['targetIdProp']), true], 'IL-2 (quant empty) → the lot');
  assert.deepEqual([l3.field, l3.value, l3.targetIdProp, l3.found], [fieldOf(model, QMS, 'article_no'), 'A-3', String(a[2]!['targetIdProp']), true], 'IL-3 → the article');
  assert.deepEqual([l4.field, l4.value, l4.found], [fieldOf(model, QMS, 'quant_ref'), '', false], 'IL-4 (none) → one empty link on the first alternative');
});

test('relations in: the lot ML-2 is tested by IL-2 (no quant) only — IL-1 names a lot too but tests its quant', () => {
  const idx = indexWith(model, [['IL-1', { quant_ref: 'Q-1', material_lot_ref: 'ML-2', article_no: 'A-1' }], ['IL-2', { quant_ref: '', material_lot_ref: 'ML-2', article_no: 'A-2' }]]);
  const lotSrc = keySource(model, String(alts(model)[1]!['targetIdProp'])).sourceId;
  const inn = linksOf(idx.get(lotSrc, 'ML-2')!, idx, model, SITE).filter((l) => l.direction === 'in' && l.relation === 'TESTS');
  assert.deepEqual(inn.flatMap((l) => l.records.map((r) => r.id)).sort(), ['IL-2']);
});

test('ontology: one edge row per alternative, in priority order, with alternative 1..3 and mapped', () => {
  const rows = mappingIndex(model, SITE).find((s) => s.sourceId === QMS)!.edges.filter((e) => e.type === 'TESTS');
  assert.deepEqual(rows.map((r) => [r.column, r.target, r.mapped, (r as { alternative?: number }).alternative]),
    alts(model).map((x, i) => [x['fkColumn'], x['targetIdProp'], true, i + 1]));
});

test('gaps: an alternative whose fkColumn has no column mapping is reported (twin: the model as it is reports none for the QMS source)', () => {
  const unmappedOf = (m: Model) => recordGaps({ model: m, site: SITE, index: createRecordIndex(m, SITE), programs: [] }).filter((g) => g.kind === 'unmapped-edges').flatMap((g) => g.items).filter((i) => i.includes(srcOf(m, QMS).path));
  assert.deepEqual(unmappedOf(model), []);
  const m = structuredClone(model) as Model;
  (alts(m)[1] as JsonObject)['fkColumn'] = 'lot_reference_nobody_maps';
  const items = unmappedOf(m);
  assert.equal(items.length, 1, JSON.stringify(items));
  assert.match(items[0]!, /TESTS/);
  assert.match(items[0]!, /lot_reference_nobody_maps/);
});

test('views: an alternative with targetIdProp element_id is an edge join field (twin: a plain edge as before)', () => {
  const m = structuredClone(model) as Model;
  const col = 'article_no';
  (srcOf(m, QMS).json['edges'] as JsonObject[]).push({ type: 'INSPECTED_AT', firstOf: [{ fkColumn: 'nobody_maps_this', targetIdProp: 'quant_no' }, { fkColumn: col, targetIdProp: 'element_id' }] } as never);
  const f = joinFields(m, SITE, QMS).filter((x) => x.kind === 'edge');
  assert.deepEqual(f.map((x) => [x.field, (x as { edge?: string }).edge]), [[fieldOf(m, QMS, col), 'INSPECTED_AT']]);
  const twin = structuredClone(model) as Model;
  (srcOf(twin, QMS).json['edges'] as JsonObject[]).push({ type: 'INSPECTED_AT', fkColumn: col, targetIdProp: 'element_id' } as never);
  assert.deepEqual(joinFields(twin, SITE, QMS).filter((x) => x.kind === 'edge').map((x) => [x.field, (x as { edge?: string }).edge]), [[fieldOf(twin, QMS, col), 'INSPECTED_AT']]);
});
