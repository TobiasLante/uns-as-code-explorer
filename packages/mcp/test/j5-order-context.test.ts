// MCP oracle 0.7.2-j order_context (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 17.11.2026: "wie wird das besser?" → "ich will alles gemacht wissen". The 8D question about an order (D2/D3) in ONE call: the eval
// pool-order-chain needed sub-agents and per-machine calls and still found "at least 15" of 17 machines.
// orderContext(order) on the V2 recording (fixtures/mcp/werk1-20261117T2018Z, .99 0.7.2-i, 17.11.2026 20:18 UTC), model core 6.3.0 @66e00d7.
// Hand values (opt-b3, python over the recording, independent of the Explorer) for CO-2026-11-07-022600-3200:
//   O1 actual: the SegmentResponses that RESPOND_TO the order (erp-segment-responses RESPONDS_TO production_order_no) — 17, each with its machine
//      (equipment_ref through the name table, ACTUAL_EQUIPMENT, stage actual): sgm-01 → sgm-001, sgm-02, sgm-03, sgm-05 → sgm-005, sgm-06 →
//      sgm-006, sgm-07, sgm-08, sgm-09, sgm-11, sgm-12, sgm-13, sgm-14, sgm-15, sgm-16, sgm-17, sgm-20, sgm-21 (17 distinct elements)
//   O2 plan: the JobOrders of the order (job_order_no <order>.<step>) — 17, each with its planned machine (machine_ref, REQUIRES_EQUIPMENT, plan)
//   O3 material lots: 674, all job_order_ref CO-2026-11-07-022600-3200.1190 (JobOrder REQUIRES_MATERIAL MaterialLot, stage plan)
//   O4 inspection lots: no model relation from InspectionLot to the order (no source edge; the records name no material lot / confirmation)
//      ⇒ an unknown whose reason names that; the value match on order_ref is given apart, basis 'value', with its counts per code list:
//      1919 — decision ACCEPT 1629, REWORK 192, REJECT 98
//   O5 an order the broker has nothing of → unknown "no record of the order on the broker", no result parts invented
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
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
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-oc-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { stream: string; subject: string; time: string; data: string };
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const O = 'CO-2026-11-07-022600-3200';
const W = 'factory.werk1.sgm.sgm-workshop.', L = 'factory.werk1.sgm.line-a.';
type OC = { actual: { id: string; element?: { elementId: string; relation: string; stage?: string } }[]; plan: { id: string; element?: { elementId: string; relation: string; stage?: string } }[];
  materialLots: { count: number; byJobOrder: Record<string, number> }; inspectionLots: { related: number; byValue?: { field: string; count: number; values: Record<string, Record<string, number>> } } };

test('O1 actual: 17 confirmations, each with the machine it ran on (aliases resolved)', () => {
  const a = createUnsContext(s, REF).orderContext!(O);
  const r = a.result as unknown as OC;
  assert.equal(r.actual.length, 17);
  assert.ok(r.actual.every((x) => x.element?.relation === 'SegmentResponse ACTUAL_EQUIPMENT Machine' && x.element.stage === 'actual'));
  const els = [...new Set(r.actual.map((x) => x.element!.elementId))].sort();
  assert.equal(els.length, 17);
  for (const e of [`${L}sgm-005`, `${L}sgm-006`, `${L}sgm-001`]) assert.ok(els.includes(e), `${e} (ERP alias resolved)`);
  for (const m of ['sgm-02', 'sgm-03', 'sgm-07', 'sgm-08', 'sgm-09', 'sgm-11', 'sgm-12', 'sgm-13', 'sgm-14', 'sgm-15', 'sgm-16', 'sgm-17', 'sgm-20', 'sgm-21'])
    assert.ok(els.some((e) => e.endsWith(`.${m}`)), m);
});

test('O2 plan: 17 job orders, each with its planned machine', () => {
  const r = createUnsContext(s, REF).orderContext!(O).result as unknown as OC;
  assert.equal(r.plan.length, 17);
  assert.ok(r.plan.every((x) => x.element?.relation === 'JobOrder REQUIRES_EQUIPMENT Machine' && x.element.stage === 'plan'));
  assert.equal(r.plan.find((x) => x.id === `${O}.1130`)?.element?.elementId, `${W}sgm-09`);
});

test('O3 material lots: 674, all for step .1190, a plan link', () => {
  const a = createUnsContext(s, REF).orderContext!(O);
  const r = a.result as unknown as OC;
  // SPEC CHANGE (opt-b3, 20.11.2026; owner: „die Liste ausgeben, nicht nur die Anzahl“ — MCP F17): the lots' keys too
  const { ids, more, ...ml } = r.materialLots as typeof r.materialLots & { ids: string[]; more?: number };
  assert.deepEqual(ml, { count: 674, byJobOrder: { [`${O}.1190`]: 674 } });
  assert.equal(ids.length + (more ?? 0), 674);
  assert.ok(a.claims.some((c) => c.relation === 'JobOrder REQUIRES_MATERIAL MaterialLot' && c.stage === 'plan'));
});

test('O4 inspection lots: no model relation → unknown with reason; the order_ref value match apart, basis value, counted per code list', () => {
  const a = createUnsContext(s, REF).orderContext!(O);
  const r = a.result as unknown as OC;
  assert.equal(r.inspectionLots.related, 0);
  // SPEC CHANGE (opt-b3, 20.11.2026; owner: „trotzdem über den Wert abgleichen, das als solches kennzeichnen und die Liste ausgeben, nicht nur
  // die Anzahl“ — MCP F16): byValue also carries the keys (at most 500, the rest counted)
  const { ids, more, ...bv } = r.inspectionLots.byValue as NonNullable<typeof r.inspectionLots.byValue> & { ids: string[]; more?: number };
  assert.deepEqual(bv, { field: 'order_ref', count: 1919, values: { decision: { ACCEPT: 1629, REJECT: 98, REWORK: 192 }, state: { DECIDED: 1919 } } });
  assert.equal(ids.length + (more ?? 0), 1919);
  assert.ok(a.unknown.some((u) => /inspection/i.test(u.question) && /no model relation|not related/i.test(u.reason)), JSON.stringify(a.unknown));
  assert.ok(a.claims.some((c) => c.basis === 'value' && /order_ref/.test(c.relation + c.statement)), 'the value match is a value claim');
});

test('O5 an unknown order: unknown, nothing invented', () => {
  const a = createUnsContext(s, REF).orderContext!('CO-NOPE');
  assert.equal(a.result, undefined);
  assert.ok(a.unknown.some((u) => /no record/i.test(u.reason)));
});
