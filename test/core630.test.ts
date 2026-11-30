// V1 oracle (feat/mcp, opt-b3, 17.11.2026): the Explorer reads core 6.3.0 = standard 7.3.0, grammar 4.13.0, UNS convention 4.0.0
// (osf-schemas core630-element-subjects @66e00d7, owner 16.11.2026 "so wie unter entities, 1:1 auch in den topics"). Expectations are
// hand-derived from the branch's own files:
//   standard/sync/uns-convention.json 4.0.0
//     ot: subjectPatterns telemetry "{elementId}.{entity}.telemetry.{attr}", transactional "{elementId}.{entity}.event.{attr}"
//         (elementId = the instance codes along partOf, any depth; entity = the profile's kgNodeLabel)
//     it: subjectPatterns transactional "business.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id}"
//   werk1: sgm-004 partOf sgm-line-a (code line-a) partOf sgm partOf werk1 partOf factory → factory.werk1.sgm.line-a.sgm-004
//          sgm-08 partOf sgm-workshop partOf sgm … → factory.werk1.sgm.sgm-workshop.sgm-08
//   InjectionMoldingMachine (kgNodeLabel InjectionMoldingMachine): Act_Temp_Mould delivery telemetry, Act_Amount_Shot transactional
//   machine-identity.json: sgm-004 erpMachineRefAliases ["sgm-04"]
//   erp-segment-responses: edge ACTUAL_EQUIPMENT fkColumn machine_id → smAttribute equipment_ref, targetIdProp element_id
//   sim-v5-qms-inspections: machine_no → machine_ref (category Link, no edge to the machine)
// Model fixture: fixtures/model/osf-schemas-core630-66e00d7.bundle, branch fixture-core630-66e00d7 (made by opt-81 from ~/c0720).
import { test, before, after } from './model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { machineJoins, elementIdOf } from '@uns-explorer/views';

const root = join(import.meta.dirname, '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-core630-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  const v = (await repo.branch('fixture-core630-66e00d7'))!;
  assert.ok(v.commit.startsWith('66e00d7'), 'the fixture is core630 @66e00d7');
  model = await loadModel(repo, v);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const resolve = (topic: string) => resolveTopic(topic, model, 'werk1', collectPatterns(model, 'werk1'));

test('core630 is read without a banner: standard 7.3.0, grammar 4.13.0, UNS convention 4.0.0, no problem', () => {
  assert.deepEqual(model.compat, { ok: true, lines: [] });
  assert.deepEqual(model.problems, []);
  // 99 files under standard/profiles: 98 profiles (profileId) + equipment-model.json (modelId SMProfile-EquipmentModel, the compact
  // equipment model, read into model.models since 0.2.9 — not a profile). Corrected after opt-81's evidence, 17.11.
  assert.equal(model.profiles.length, 98, 'every profile file with a profileId');
  assert.ok((model.models ?? []).some((m) => m.path === 'standard/profiles/equipment/equipment-model.json'), 'the equipment model is read as a model');
});

test('element_id of a line machine and of a pool machine (any depth)', () => {
  assert.equal(elementIdOf(model, 'werk1', 'sgm-004'), 'factory.werk1.sgm.line-a.sgm-004');
  assert.equal(elementIdOf(model, 'werk1', 'sgm-08'), 'factory.werk1.sgm.sgm-workshop.sgm-08');
});

test('IT subject 4.0.0: business.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id} is a record of its source', () => {
  const r = resolve('business.factory.werk1.SegmentResponse.erp-segment-responses.created.RK-0000337912');
  assert.equal(r.kind, 'record');
  if (r.kind !== 'record') return;
  assert.equal(r.source.sourceId, 'erp-segment-responses');
  assert.equal(r.entity, 'SegmentResponse');
  assert.equal(r.eventType, 'created');
  assert.equal(r.id, 'RK-0000337912');
  assert.equal(r.previous, undefined, 'the current form, not a previous one');
});

test('IT subject 4.0.0: an id with an encoded dot is decoded (job order CO-….1200)', () => {
  const r = resolve('business.factory.werk1.JobOrder.erp-job-orders.created.CO-2026-10-05-130649-3043%2E1200');
  assert.equal(r.kind, 'record');
  if (r.kind !== 'record') return;
  assert.equal(r.source.sourceId, 'erp-job-orders');
  assert.equal(r.id, 'CO-2026-10-05-130649-3043.1200');
});

test('OT subject 4.0.0: {elementId}.{entity}.telemetry|event.{attr} is a property of the machine, delivery checked', () => {
  const t = resolve('factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.Act_Temp_Mould');
  assert.equal(t.kind, 'property');
  if (t.kind === 'property') {
    assert.equal(t.instance.id, 'sgm-004');
    assert.equal(t.property.name, 'Act_Temp_Mould');
    assert.equal(t.deliveryMatches, true);
  }
  const e = resolve('factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.event.Act_Amount_Shot');
  assert.equal(e.kind, 'property');
  if (e.kind === 'property') {
    assert.equal(e.property.name, 'Act_Amount_Shot');
    assert.equal(e.deliveryMatches, true);
  }
  const x = resolve('factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.Act_Amount_Shot');
  assert.equal(x.kind, 'property');
  if (x.kind === 'property') assert.equal(x.deliveryMatches, false, 'a transactional attribute on the telemetry token');
});

// records as the hub carries them under 4.0.0 (envelope as in fixtures/hub: { data, entity, eventType, id, profileRef, … })
function hubWith(recs: { subject: string; entity: string; profileRef: string; id: string; data: Record<string, unknown> }[]): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  let at = Date.parse('2026-11-17T09:00:00Z');
  for (const r of recs) {
    const payload = { data: r.data, delivery: 'transactional', entity: r.entity, eventType: 'created', id: r.id, profileRef: r.profileRef, timestamp: new Date(at).toISOString() };
    s.ingest({ topic: r.subject, payload: Buffer.from(JSON.stringify(payload)), receivedAt: at, meta: { stream: 'BUSINESS' } });
    at += 1000;
  }
  return s;
}

test('joins under 4.0.0: a segment response naming "sgm-04" joins sgm-004 by its edge; an inspection lot naming sgm-08 is resolved', () => {
  const s = hubWith([
    { subject: 'business.factory.werk1.SegmentResponse.erp-segment-responses.created.RK-0000337775', entity: 'SegmentResponse', profileRef: 'SMProfile-SegmentResponse', id: 'RK-0000337775',
      data: { segment_response_no: 'RK-0000337775', production_order_ref: 'CO-2026-10-05-130649-3043', sequence: 1180, equipment_ref: 'sgm-04', qty_actual: 125, status: 'FINAL_CONFIRMED' } },
    { subject: 'business.factory.werk1.InspectionLot.sim-v5-qms-inspections.created.QMLOT-O-CO-2026-10-05-130649-3043', entity: 'InspectionLot', profileRef: 'SMProfile-InspectionLot', id: 'QMLOT-O-CO-2026-10-05-130649-3043',
      data: { lot_no: 'QMLOT-O-CO-2026-10-05-130649-3043', article_ref: '_V4_14-0204-004', order_ref: 'CO-2026-10-05-130649-3043', machine_ref: 'sgm-08', decision: 'ACCEPT', quantity: 125, sample_size: 20 } },
  ]);
  const a = machineJoins(s, 'sgm-004')!;
  assert.equal(a.elementId, 'factory.werk1.sgm.line-a.sgm-004');
  const sr = a.groups.find((g) => g.profileId === 'SMProfile-SegmentResponse');
  assert.ok(sr, 'the segment response joins sgm-004');
  assert.equal(sr.count, 1);
  assert.equal(sr.records[0]!.how, 'edge');
  assert.equal(sr.records[0]!.field.edge, 'ACTUAL_EQUIPMENT');
  assert.deepEqual(sr.records[0]!.name, { name: 'sgm-04', via: 'alias' });
  const b = machineJoins(s, 'sgm-08')!;
  assert.equal(b.elementId, 'factory.werk1.sgm.sgm-workshop.sgm-08');
  // SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: a refOnly reference is a value, counted apart, never a join — MCP F13): the
  // inspection lot names sgm-08 only in its refOnly machine_ref → byReference
  assert.ok(!b.groups.some((g) => g.profileId === 'SMProfile-InspectionLot' && g.reference === undefined), 'not joined');
  const il = b.groups.find((g) => g.profileId === 'SMProfile-InspectionLot' && g.reference !== undefined);
  assert.ok(il, 'the inspection lot counts for sgm-08 by reference');
  assert.deepEqual([il.reference!.field, il.reference!.target, il.count, il.records[0]!.how], ['machine_ref', 'Machine', 1, 'reference']);
});
