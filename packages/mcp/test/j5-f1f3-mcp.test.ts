// MCP oracle 0.7.2-j J5 F1 + F3 (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// opt-81's replay check of the pool order CO-2026-11-07-022600-3200 on V2 (17.11.): the actual machines are reachable only by one
// record_history call per confirmation (F1: a follow step carries no data and no element), and an 8D cannot get the decision split of the
// inspection lots of a machine (F3: joined_records lists at most 200, no count by code list).
//   F1 follow: a step to a record whose source declares an edge to equipment (targetIdProp element_id) — or whose envelope carries element_id —
//      carries `element`: { elementId, id, field, relation, stage, how } — resolved like joined_records (how 'element' from the envelope,
//      else 'edge' through the model's name table); a step without such a field has no `element`; a name the model lacks → no element, and an
//      unknown in the answer naming record and value
//   F3 joinedRecords: each group carries `values` — for every property of the group's profile that has an enum (a code list in git), the
//      counts of its values over ALL joined records of the group (not cut by limit); the werk1 InspectionLot profile: decision
//      ACCEPT | REWORK | REJECT (standard/profiles/quality/inspection-lot.json); an enum property without any value in the group is left out;
//      a profile without enum properties: values {}
// Model core 6.3.0 @66e00d7: erp-segment-responses RESPONDS_TO production_order_no → production_order_no, ACTUAL_EQUIPMENT machine_id →
// element_id (smAttribute equipment_ref); machine-identity sgm-005 aliases [sgm-05]; sgm-08 a pool machine (sgm-workshop).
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
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f1f3-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const O = 'CO-2026-11-07-022600-3200';
type R = { entity: string; profile: string; sourceId: string; id: string; data: Record<string, unknown>; element_id?: string };
function hub(recs: R[]): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  let at = Date.parse('2026-11-17T19:00:00Z');
  for (const r of recs) {
    const payload = { data: r.data, delivery: 'transactional', entity: r.entity, eventType: 'created', id: r.id, profileRef: r.profile, timestamp: new Date(at).toISOString(), ...(r.element_id ? { element_id: r.element_id } : {}) };
    s.ingest({ topic: `business.factory.werk1.${r.entity}.${r.sourceId}.created.${encodeURIComponent(r.id).replace(/\./g, '%2E')}`, payload: Buffer.from(JSON.stringify(payload)), receivedAt: at, meta: { stream: 'BUSINESS' } });
    at += 1000;
  }
  return s;
}
const PO: R = { entity: 'ProductionOrder', profile: 'SMProfile-ProductionOrder', sourceId: 'erp-production-orders', id: O, data: { production_order_no: O } };
const SR = (id: string, eq: string, element_id?: string): R => ({ entity: 'SegmentResponse', profile: 'SMProfile-SegmentResponse', sourceId: 'erp-segment-responses', id,
  data: { segment_response_no: id, production_order_ref: O, equipment_ref: eq, process_segment_ref: 'POOL-SGM' }, ...(element_id ? { element_id } : {}) });
const IL = (id: string, m: string, decision: string): R => ({ entity: 'InspectionLot', profile: 'SMProfile-InspectionLot', sourceId: 'sim-v5-qms-inspections', id,
  data: { lot_no: id, machine_ref: m, order_ref: O, decision } });

test('F1 follow from the order: each confirmation step carries the machine it names (alias resolved, envelope element_id preferred)', () => {
  const ctx = createUnsContext(hub([PO, SR('RK-1', 'sgm-05'), SR('RK-2', 'sgm-04', 'factory.werk1.sgm.sgm-workshop.sgm-08'), SR('RK-3', 'sgm-99')]), REF);
  const a = ctx.follow('erp-production-orders', O, 1);
  const step = (id: string) => a.result?.find((s) => s.id === id) as (Record<string, unknown> & { element?: Record<string, unknown> }) | undefined;
  assert.deepEqual(step('RK-1')?.element, { elementId: 'factory.werk1.sgm.line-a.sgm-005', id: 'sgm-005', field: 'equipment_ref', relation: 'SegmentResponse ACTUAL_EQUIPMENT Machine', stage: 'actual', how: 'edge' });
  assert.deepEqual(step('RK-2')?.element, { elementId: 'factory.werk1.sgm.sgm-workshop.sgm-08', id: 'sgm-08', field: 'element_id', relation: 'SegmentResponse.element_id', stage: 'actual', how: 'element' });
  assert.equal(step('RK-3')?.element, undefined, 'sgm-99 is no name of the model');
  assert.ok(a.unknown.some((u) => /RK-3/.test(u.question + u.reason) && /sgm-99/.test(u.question + u.reason)), JSON.stringify(a.unknown));
  assert.equal((a.result?.find((s) => s.id === O) as Record<string, unknown> | undefined)?.['element'], undefined, 'the order itself names no equipment');
});

test('F3 joinedRecords counts the code-list values of a group over all its records (not cut by limit)', () => {
  const recs = [IL('L1', 'sgm-005', 'ACCEPT'), IL('L2', 'sgm-05', 'ACCEPT'), IL('L3', 'sgm-005', 'REJECT'), IL('L4', 'sgm-005', 'REWORK'), IL('L5', 'sgm-005', 'ACCEPT')];
  const ctx = createUnsContext(hub(recs), REF);
  // SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: a refOnly reference is a value, counted apart as byReference, MCP F13): the
  // inspection lots name the machine only in their refOnly field — counted in byReference (no record list), the code lists as before
  const g = ctx.joinedRecords('sgm-005', { limit: 2 }).result?.byReference?.find((x) => x.profileId === 'SMProfile-InspectionLot') as (Record<string, unknown> & { count: number }) | undefined;
  assert.equal(g?.count, 5);
  assert.deepEqual(g?.['values'], { decision: { ACCEPT: 3, REJECT: 1, REWORK: 1 } }, 'decision counted over all five; state has no value in these records');
  const ctx2 = createUnsContext(hub([SR('RK-1', 'sgm-05')]), REF);
  const g2 = ctx2.joinedRecords('sgm-005').result?.groups.find((x) => x.profileId === 'SMProfile-SegmentResponse') as Record<string, unknown> | undefined;
  assert.ok(g2 && typeof g2['values'] === 'object', 'values is always there');
});
