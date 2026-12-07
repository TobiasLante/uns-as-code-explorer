// MCP oracle (feat/mcp, opt-b3, 17.11.2026): the read-only tools of @uns-explorer/mcp on core 6.3.0 (@66e00d7) with records in the
// 4.0.0 hub form. Every expectation is hand-derived from the branch's files (paths below) — not from Explorer output:
//   instances: sgm-004 partOf sgm-line-a (code line-a) → factory.werk1.sgm.line-a.sgm-004, file sgm-line-a.instance.json, WorkCell
//              sgm-08 partOf sgm-workshop → sgm → werk1 → factory; WorkUnit; class SMProfile-InjectionMoldingMachine; file sgm-workshop.instance.json
//   mappings/machine-identity.json: sgm-004 aliases ["sgm-04"]; cnc-002 aliases ["cnc-02"]; cnc-mtc-01 mirrorOf cnc-002
//   sources/rest/erp-segment-responses.json: ACTUAL_EQUIPMENT fk machine_id → equipment_ref → element_id
//   sources/rest/erp-material-lots.json: REQUIRES_MATERIAL fk job_order_ref → job_order_no, direction "in" (JobOrder REQUIRES_MATERIAL MaterialLot)
//   recipes/recipe-v4-14-0204-004.json: RECIPE-V4-14-0204-004 v1.1.0, match {article _V4_14-0204-004, equipmentClass IMM} — the only
//              recipe whose match fits (article _V4_14-0204-004, IMM); recipe:mould_temp_band [60, 90], toleranceSource process_estimate
//   settings/sgm-08.settings.json: SETTINGS-sgm-08 v2.0.0, capability:injection_speed [0, 200], capability:cooling_flow [0, 40]
//   standard/contract.json: SegmentResponse ACTUAL_EQUIPMENT [EquipmentClass, Machine]; aliases.RUNS_ON → "… actual: OperationsResponse
//              MADE_UP_OF SegmentResponse ACTUAL_EQUIPMENT Machine"; edgeAliases OF_ARTICLE (MaterialLot) → DEFINED_BY; Machine PART_OF [WorkCenter] only
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { UnsContext, ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
const T0 = Date.parse('2026-11-17T09:00:00Z');
let dir = '';
let model: Model;
let ctx: UnsContext;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
  ctx = createUnsContext(hub(), REF);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const rec = (entity: string, sourceId: string, id: string, data: Record<string, unknown>, at: number) => ({ entity, sourceId, id, data, at });
// a small 4.0.0 hub: two steps of order CO-…-3043 (1180 on sgm-04 = sgm-004, 1200 on sgm-08), the job order 1200, two lots made for it
const RECORDS = [
  rec('SegmentResponse', 'erp-segment-responses', 'RK-0000337775', { segment_response_no: 'RK-0000337775', production_order_ref: 'CO-2026-10-05-130649-3043', sequence: 1180, equipment_ref: 'sgm-04', qty_actual: 125, status: 'FINAL_CONFIRMED' }, T0),
  rec('SegmentResponse', 'erp-segment-responses', 'RK-0000337912', { segment_response_no: 'RK-0000337912', production_order_ref: 'CO-2026-10-05-130649-3043', sequence: 1200, equipment_ref: 'sgm-08', qty_actual: 128, status: 'FINAL_CONFIRMED' }, T0 + 3_600_000),
  rec('JobOrder', 'erp-job-orders', 'CO-2026-10-05-130649-3043.1200', { job_order_no: 'CO-2026-10-05-130649-3043.1200', machine_ref: 'sgm-08', workorder_ref: 'CO-2026-10-05-130649-3043', status: 'FINAL_CONFIRMED' }, T0 + 3_600_000),
  rec('MaterialLot', 'erp-material-lots', 'CH-sgm-08-2026102209-006', { material_lot_no: 'CH-sgm-08-2026102209-006', article_ref: '_V4_14-0204-004', job_order_ref: 'CO-2026-10-05-130649-3043.1200', quantity: 16, unit_of_measure: 'PCS', status: 'AVAILABLE' }, T0 + 3_700_000),
  rec('MaterialLot', 'erp-material-lots', 'CH-sgm-08-2026102209-007', { material_lot_no: 'CH-sgm-08-2026102209-007', article_ref: '_V4_14-0204-004', job_order_ref: 'CO-2026-10-05-130649-3043.1200', quantity: 8, unit_of_measure: 'PCS', status: 'AVAILABLE' }, T0 + 3_800_000),
];
function hub(): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of RECORDS) {
    const payload = { data: r.data, delivery: 'transactional', entity: r.entity, eventType: 'created', id: r.id, timestamp: new Date(r.at).toISOString() };
    s.ingest({ topic: `business.factory.werk1.${r.entity}.${r.sourceId}.created.${encodeURIComponent(r.id).replace(/\./g, '%2E')}`, payload: Buffer.from(JSON.stringify(payload)), receivedAt: r.at, meta: { stream: 'BUSINESS' } });
  }
  return s;
}

test('read only: the context has exactly the six reading tools, nothing that writes', () => {
  // PIN MOVED 0.7.2-j J5c/order_context (opt-b3, oracle author): + recordHistory, + orderContext (reads the broker's versions of one record) — still nothing that writes
  // PIN MOVED 0.2.19 F5/F7 (opt-b3, oracle author, 18.11.2026): + fill, + modelSources (loads records by key / by source before an answer — reads only)
  // PIN MOVED limitsAt (opt-b3, 19.11.2026; owner via opt-81 „active_limits … samt der Rezept- und Settings-Version, die zur Laufzeit galt“): reads
  // the model's git history only. PIN MOVED warm (opt-b3, 19.11.2026, F12): asks the broker's sources ahead — reads only.
  // PIN MOVED planCheck, machineSignals (opt-b3, 19.11.2026, F15, owner's list): read the model and the broker only
  // PIN MOVED modelGaps (opt-b3, 20.11.2026, F16, owner: „ftlinx-01 … müsste das Modell als Erstes melden“): reads the app's gaps only
  // PIN MOVED countCheck (opt-b3, 20.11.2026, F27, opt-81: „Your cross-check via window_query is exactly right. Keep it.“): reads only
  // PIN MOVED windowQuery (opt-b3, 20.11.2026, F22, owner decision „window questions summed in UNSaC central“): asks UNSaC for sums — reads only
  // PIN MOVED elementOf (cap-freeze, 29.11.2026, rc4 freeze: the answer check asked resolveName for every value of a 7,577-entry work record):
  // resolveName's element_id from the model's name table, no answer made — reads the model only
  // PIN MOVED followAsync, orderContextAsync (LEAD, 02.12.2026, K1 night 2: order_context held the app's main process over a second while it
  // followed an order of 6,000 records): the same follow and order context with the event loop let through — read only, as follow and orderContext
  assert.deepEqual(Object.keys(ctx).sort(), ['activeLimits', 'checkEdge', 'countCheck', 'elementOf', 'fill', 'follow', 'followAsync', 'getElement', 'joinedRecords', 'limitsAt', 'machineSignals', 'modelGaps', 'modelSources', 'orderContext', 'orderContextAsync', 'planCheck', 'recordHistory', 'resolveName', 'warm', 'windowQuery', 'workRecord']);
});

test('every answer names the model it came from', () => {
  assert.deepEqual(ctx.resolveName('sgm-004').model, REF);
});

test('resolveName: the ERP alias sgm-04 is sgm-004, from machine-identity.json', () => {
  const a = ctx.resolveName('sgm-04');
  assert.deepEqual(a.result, { name: 'sgm-04', elementId: 'factory.werk1.sgm.line-a.sgm-004', id: 'sgm-004', via: 'alias' });
  assert.deepEqual(a.unknown, []);
  assert.ok(a.claims.some((c) => c.file === 'sites/werk1/mappings/machine-identity.json' && c.basis === 'model'), 'the mapping file is named');
});

test('resolveName: cnc-02 is cnc-002 — cnc-mtc-01 is only its mirror (mirrorOf cnc-002), not a second machine', () => {
  const a = ctx.resolveName('cnc-02');
  assert.equal(a.result?.id, 'cnc-002');
  assert.equal(a.result?.elementId, 'factory.werk1.cnc.line-a.cnc-002');
});

test('resolveName: a name the model does not know is unknown with a reason, never a guess', () => {
  const a = ctx.resolveName('sgm-99');
  assert.equal(a.result, undefined);
  assert.equal(a.unknown.length, 1);
  assert.ok(a.unknown[0]!.reason.length > 0);
});

test('getElement: sgm-08 is a WorkUnit of the pool, its partOf chain up to the root, its instance file', () => {
  const a = ctx.getElement('sgm-08');
  assert.deepEqual(a.result, {
    elementId: 'factory.werk1.sgm.sgm-workshop.sgm-08', id: 'sgm-08', code: 'sgm-08', class: 'SMProfile-InjectionMoldingMachine', equipmentLevel: 'WorkUnit',
    partOf: ['sgm-08', 'sgm-workshop', 'sgm', 'werk1', 'factory'], file: 'sites/werk1/instances/sgm-workshop.instance.json',
    // PIN MOVED 0.2.19 F6 (opt-b3, oracle author, 18.11.2026): + sources — the model sources bound to the element; sgm-08 has none in git
    sources: [],
    // PIN MOVED 0.2.22 F21 (opt-b3, oracle author, 20.11.2026): + attributes — every other field of the instance as its file has it
    // (sgm-workshop.instance.json gives sgm-08 a name)
    attributes: { name: 'Spritzguss 1300kN Arburg Allrounder 520S (v4-SGM-014)' },
  });
  assert.deepEqual(ctx.getElement('factory.werk1.sgm.sgm-workshop.sgm-08').result?.id, 'sgm-08', 'by element_id too');
});

test('joinedRecords: the step on "sgm-04" joins sgm-004 by SegmentResponse ACTUAL_EQUIPMENT Machine — an actual, by edge', () => {
  const a = ctx.joinedRecords('sgm-004');
  const g = a.result!.groups.find((x) => x.profileId === 'SMProfile-SegmentResponse')!;
  assert.equal(g.count, 1);
  assert.equal(g.records[0]!.id, 'RK-0000337775');
  assert.equal(g.records[0]!.relation, 'SegmentResponse ACTUAL_EQUIPMENT Machine');
  assert.equal(g.records[0]!.how, 'edge');
  const c = a.claims.find((x) => x.relation === 'SegmentResponse ACTUAL_EQUIPMENT Machine')!;
  assert.equal(c.file, 'sites/werk1/sources/rest/erp-segment-responses.json');
  assert.equal(c.stage, 'actual');
});

test('joinedRecords: the window decides — sgm-08 has its step at T0+1h, nothing before', () => {
  assert.equal(ctx.joinedRecords('sgm-08', { from: T0 + 3_000_000 }).result!.groups.find((x) => x.profileId === 'SMProfile-SegmentResponse')?.count, 1);
  const none = ctx.joinedRecords('sgm-08', { to: T0 + 1_000_000 });
  assert.equal(none.result!.groups.find((x) => x.profileId === 'SMProfile-SegmentResponse'), undefined);
});

test('follow: from a lot to its job order is JobOrder REQUIRES_MATERIAL MaterialLot — a declared edge read inwards, a PLAN link', () => {
  const a = ctx.follow('erp-material-lots', 'CH-sgm-08-2026102209-006', 1);
  const step = a.result!.find((s) => s.sourceId === 'erp-job-orders' && s.id === 'CO-2026-10-05-130649-3043.1200');
  assert.ok(step, 'the job order is reached');
  assert.equal(step.via?.relation, 'REQUIRES_MATERIAL');
  assert.equal(step.via?.basis, 'edge');
  assert.equal(step.via?.direction, 'in');
  const c = a.claims.find((x) => x.relation === 'JobOrder REQUIRES_MATERIAL MaterialLot')!;
  assert.equal(c.file, 'sites/werk1/sources/rest/erp-material-lots.json');
  assert.equal(c.stage, 'plan', 'REQUIRES_* is the plan; no source delivers ACTUAL_MATERIAL');
});

test('activeLimits: sgm-08 with article _V4_14-0204-004 — the recipe of part × machine class and the settings of the machine', () => {
  const a = ctx.activeLimits('sgm-08', { article: '_V4_14-0204-004' });
  assert.deepEqual(a.result!.recipe, { recipeId: 'RECIPE-V4-14-0204-004', version: '1.1.0', match: { article: '_V4_14-0204-004', equipmentClass: 'SMProfile-InjectionMoldingMachine' }, file: 'sites/werk1/recipes/recipe-v4-14-0204-004.json',
    owner: 'Process Engineering' });   // PIN MOVED 0.7.2-j J5 (opt-b3, oracle author): owner from the file (O1, j5-mcp.test.ts)
  assert.deepEqual(a.result!.settings, { settingsId: 'SETTINGS-sgm-08', version: '2.0.0', file: 'sites/werk1/settings/sgm-08.settings.json', owner: 'Maintenance' });   // PIN MOVED idem
  const mould = a.result!.bands.find((b) => b.ref === 'recipe:mould_temp_band')!;
  assert.deepEqual(mould.value, [60, 90]);
  assert.equal(mould.toleranceSource, 'process_estimate');
  assert.equal(mould.owner, 'recipe');
  assert.equal(mould.capability?.['cp_min'], 1.33);
  const speed = a.result!.bands.find((b) => b.ref === 'capability:injection_speed')!;
  assert.deepEqual(speed.value, [0, 200]);
  assert.equal(speed.owner, 'settings');
});

test('activeLimits: "active at time t" is unknown — no record carries a recipe or settings version', () => {
  const a = ctx.activeLimits('sgm-08', { article: '_V4_14-0204-004', at: T0 });
  assert.ok(a.unknown.some((u) => /version/i.test(u.question + u.reason)), 'the gap is named');
  assert.equal(a.result?.recipe?.version, '1.1.0', 'the current version is still given, as current');
});

test('activeLimits without an article: no recipe is chosen, the settings still are', () => {
  const a = ctx.activeLimits('sgm-08');
  assert.equal(a.result!.recipe, undefined);
  assert.equal(a.result!.settings?.version, '2.0.0');
  assert.ok(a.unknown.length >= 1);
});

test('checkEdge: conform, alias (RUNS_ON, OF_ARTICLE) and not in the contract', () => {
  assert.deepEqual(ctx.checkEdge('SegmentResponse', 'ACTUAL_EQUIPMENT', 'Machine').result, { verdict: 'conform', triple: 'SegmentResponse ACTUAL_EQUIPMENT Machine' });
  const runs = ctx.checkEdge('SegmentResponse', 'RUNS_ON', 'Machine').result!;
  assert.equal(runs.verdict, 'alias');
  if (runs.verdict === 'alias') { assert.equal(runs.source, 'aliases'); assert.match(runs.use, /SegmentResponse ACTUAL_EQUIPMENT Machine/); }
  const of = ctx.checkEdge('MaterialLot', 'OF_ARTICLE', 'Article').result!;
  assert.equal(of.verdict, 'alias');
  if (of.verdict === 'alias') { assert.equal(of.source, 'edgeAliases'); assert.equal(of.use, 'MaterialLot DEFINED_BY Article'); }
  assert.deepEqual(ctx.checkEdge('Machine', 'PART_OF', 'ProductionLine').result, { verdict: 'not-in-contract', asked: 'Machine PART_OF ProductionLine' });
});
