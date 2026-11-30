// UX-C6 oracle (0.2.8, owner 29.10.2026: "https://github.com/TobiasLante/osf-schemas/tree/core600 — das wird das neue next. dass musst
// du im unsac-explorer verarbeiten können"). The real branch core600 (fixtures/model/osf-schemas-core600.bundle, commit 8aa8816):
// core 6.0.0 = standard 7.0.0, grammar 4.12.0, UNS convention 2.0.0 — ISA-88 batch profiles, machines as WorkCell of a
// ProductionLine, Tooling, B2MML code lists by valueMap, fixed values by const. Expectations come from the branch's own files.
import { test, before, after } from './model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { mappingIndex, coverage, modelMap } from '@uns-explorer/ontology';

const root = join(import.meta.dirname, '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-core6-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600.bundle'), 'core600:core600']);
  const repo = openRepo(dir);
  const tag = (await repo.tags()).find((t) => t.name === 'core600') ?? { name: 'core600', version: '', commit: execFileSync('git', ['-C', dir, 'rev-parse', 'core600'], { encoding: 'utf8' }).trim(), date: '', author: '', subject: '' };
  model = await loadModel(repo, tag);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const site = () => model.sites.find((s) => s.name === 'werk1')!;
const mapsOf = (sourceId: string) => (site().sources.find((s) => s.sourceId === sourceId)!.json['columnMappings'] as unknown[]).filter(isObj);

test('core600 is read without a banner: core 7.0.0, grammar 4.12.0, UNS convention 2.0.0, no problem', () => {
  assert.deepEqual(model.compat, { ok: true, lines: [] });
  assert.deepEqual(model.problems, []);
  assert.equal(model.profiles.length, 99, 'every profile file of the branch');
});

test('the model map: the 14 ISA-88 batch profiles in Batch; the discrete machines are WorkCells; Tooling under equipment', () => {
  const map = modelMap(model, 'werk1');
  const cards = (d: string) => map.domains.filter((x) => x.domain === d).flatMap((x) => x.columns.flatMap((c) => c.cards));
  const batchFiles = model.profiles.filter((p) => p.path.startsWith('standard/profiles/batch/'));
  assert.equal(batchFiles.length, 14);
  assert.deepEqual(cards('batch').map((c) => c.profileId).sort(), batchFiles.map((p) => p.profileId).sort());
  const workCells = model.profiles.filter((p) => isObj(p.json['isa95']) && p.json['isa95']['equipmentLevel'] === 'WorkCell').map((p) => p.profileId).sort();
  assert.deepEqual(workCells, ['SMProfile-CNC-Machine', 'SMProfile-InjectionMoldingMachine', 'SMProfile-Machine']);
  for (const id of workCells) assert.equal(cards('equipment').find((c) => c.profileId === id)?.level, 'WorkCell', id);
  assert.ok(cards('equipment').some((c) => c.profileId === 'SMProfile-Tooling'), 'Tooling');
});

test('a fixed value (const) is a mapping too: production order operations_type = Production, counted as mapped', () => {
  const src = mappingIndex(model, 'werk1').find((m) => m.sourceId === 'erp-production-orders')!;
  const row = src.targets[0]!.rows.find((r) => r.to === 'operations_type');
  assert.ok(row, 'the const row is there');
  assert.equal(row.const, 'Production');
  assert.equal(row.from, '= Production');
  const cov = coverage(model, 'werk1').find((c) => c.profileId === src.targets[0]!.profileId)!;
  assert.ok(cov.mapped.includes('operations_type'), 'coverage counts it');
});

test('a code list (valueMap) rides with its row: status offen → Waiting … storniert → Cancelled', () => {
  const src = mappingIndex(model, 'werk1').find((m) => m.sourceId === 'erp-production-orders')!;
  const row = src.targets[0]!.rows.find((r) => r.to === 'status')!;
  const file = mapsOf('erp-production-orders').find((m) => m['smAttribute'] === 'status')!;
  assert.deepEqual(row.values, file['valueMap']);
  assert.equal(row.values?.['storniert'], 'Cancelled');
});

test('every column mapping of every IT source of core600 becomes a row — none dropped (column, const)', () => {
  for (const m of mappingIndex(model, 'werk1').filter((x) => x.world === 'it')) {
    const want = mapsOf(m.sourceId).filter((c) => typeof c['smAttribute'] === 'string').map((c) => c['smAttribute'] as string).sort();
    assert.deepEqual(m.targets[0]!.rows.map((r) => r.to).sort(), want, m.sourceId);
  }
});
