// Owner 10.12.2026 (8D sgm-006: "Core facts stated 2 of 9 · 2 of 9") and the review of 20261209T230012-explorer-nightly-b49ed0d: the
// evaluation failed facts the answers state, and scored counts against a work record that held fewer of the case's records than the ERP.
//  (a) a decision count written in words ("five rejects", "both were accepted") or next to one lot's own decision ("sample size 2, decision
//      ACCEPT") was bound to the wrong number — 8D REJECT 5 ✗ on the UNS-as-Code side, lot trace ACCEPT 2 ✗ on the Export side
//  (b) UNS-as-Code's record said complete with 423 of the order's 468 confirmations and 381 of its 440 lots (the ERP by the same key, the same
//      broker): good 4,890 / scrap 67 / lots 381 were taken as the case's facts — no answer could state them
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionStated, factCheck, keyShortfall, withKeyShortfall, withRecordCounts } from '../src/main/export-lane.ts';
import type { RecipeLine } from '../src/main/export-lane.ts';

// the + UNS-as-Code answer of the nightly's 8D (state-0), the sentences that speak of the rejections
const PLANT_8D = [
  'Its 381 material lots belong to it, as do 72 inspection lots: 1 first-article lot and 71 in-process lots, of which 5 were rejected. Each of the 5 rejections has its own automatic nonconformance report.',
  '| 5 automatic NCRs, one per rejected lot, all with the code "critical fail", created at the same times as the rejections | QMS NCRs | Each NCR records its inspection lot (proven). |',
  '| Four of the five rejections fall between 21:02 and 22:46 UTC, in the last two hours before the order closed at 22:51. | QMS inspections, ERP segment response | Compared by time only. |',
  '- **Reject clustering by lot, shift or tool change:** five rejects among 71 lots is too few to call a pattern. The mounted mould and the tool changes are not recorded.',
].join('\n');
// the Export answer of the nightly's lot trace (state-4)
const PLAIN_TRACE = [
  'Lot CH-sgm-04-2026120922-052 is 16 pieces of article _V4_14-0204-005, booked on 2026-12-09 at 22:51 UTC. Two closed inspection lots belong to it, a first-article lot and an in-process lot, and both were accepted.',
  '| Inspection lot 1 is FALOT-_V4_14-0204-005-INHOUSE-PLN. It is a first-article inspection (QMP-FIRSTARTICLE) with 1 piece, sample size 2, decision ACCEPT, closed, created 22:51:08.817 UTC. | QMS inspections | The inspection names the material lot. |',
  '| Inspection lot 2 is QMLOT-P-sgm-04-_V4_14-0204-005-2026-12-09T2251. It is an in-process inspection (QMP-SPRITZ-INPROC) with quantity 5,404, sample size 200, decision ACCEPT, closed, created 22:51:08.817 UTC. | QMS inspections | Same links as lot 1. |',
].join('\n');

test('F1 (a) 8D: "five rejects among 71 lots", "Four of the five rejections", "one per rejected lot" — REJECT 5 is stated', () => {
  assert.equal(decisionStated(PLANT_8D, 'REJECT', 5), true);
  assert.equal(decisionStated(PLANT_8D, 'REJECT', 4), false, 'TWIN: the record holds 4 rejections, the answer says 5');
});

test('F2 (a) lot trace: "both were accepted" states ACCEPT 2; one lot\'s own "decision ACCEPT" next to its sample size is no count', () => {
  assert.equal(decisionStated(PLAIN_TRACE, 'ACCEPT', 2), true);
  assert.equal(decisionStated('| Inspection lot 2 is Q-7, quantity 5,404, sample size 200, decision ACCEPT, closed. |', 'ACCEPT', 200), false, 'TWIN: a sample size is no decision count');
  assert.equal(decisionStated('| Inspection lot 2 is Q-7, sample size 200, decision ACCEPT, closed. |', 'ACCEPT', 2), false, 'TWIN: no count stated at all');
  assert.equal(decisionStated('Decisions: rework 4, accept 3, reject 1.', 'REWORK', 4), true, 'the plural "Decisions:" list is still a count');
  assert.equal(decisionStated('Inspection lots: decision REJECT 4 of 99.', 'REJECT', 4), true, 'a number in the clause of "decision" still binds');
});

// an order record with 3 confirmations and 2 lots; the ERP by the order number gives 5 confirmations and 2 lots
const conf = (i: number) => ({ informationObjectType: 'BdeConfirmation', object: { id: `C-${i}`, sourceId: 'erp-bde-confirmations' }, path: [{ from: 'PO-1', to: `C-${i}` }], data: { order_no: 'PO-1', machine_no: 'm-1', good_qty: 10, scrap_qty: 1 } });
const lot = (i: number) => ({ informationObjectType: 'MaterialLot', object: { id: `L-${i}`, sourceId: 'erp-material-lots' }, path: [{ from: 'PO-1', to: `L-${i}` }], data: { order_no: 'PO-1' } });
const REC = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, complete: true, notes: [], entries: [
  { informationObjectType: 'ProductionOrder', object: { id: 'PO-1', sourceId: 'erp-production-orders' }, path: [], data: { order_no: 'PO-1' } },
  conf(1), conf(2), conf(3), lot(1), lot(2),
] };
const line = (system: string, rows: number): RecipeLine => ({ system, search: 'the ERP queried by "PO-1"', rows, inRecord: 0, key: '"PO-1"' });
const RECIPE = [line('erp-bde-confirmations', 5), line('erp-material-lots', 2), line('erp-production-orders', 1), { system: 'sim-v5-qms-inspections', search: "the system's export of 2026-12-08T15:24Z … 2026-12-10T00:43Z", rows: 9495, inRecord: 0 }];
const labels = (rec: Record<string, unknown>) => factCheck('3 lots, 30 good and 3 scrap, 50 good and 5 scrap.', rec, () => undefined).facts.map((f) => `${f.label} ${f.expect}`);

test('F3 (b) the record holds fewer of a type than the ERP gives by the same key: said, and that type gives no count to score', () => {
  assert.deepEqual(keyShortfall(REC, RECIPE), ['not all entries came: BdeConfirmation: the work record holds 3 of the 5 records erp-bde-confirmations gives for "PO-1"']);
  assert.ok(labels(REC).includes('good parts confirmed 30'), 'base: without the check the record\'s 3 confirmations are scored');
  const checked = labels(withKeyShortfall(REC, RECIPE));
  assert.ok(!checked.some((l) => /good parts|scrap/.test(l)), `no good/scrap fact from 3 of 5 confirmations: ${checked.join(' · ')}`);
  assert.deepEqual(withKeyShortfall(REC, RECIPE)['notes'], keyShortfall(REC, RECIPE));
  assert.deepEqual(REC.notes, [], 'the record itself is not changed');
});

test('F4 (b) TWIN: the record holds every record the ERP gives by the key (or a system pulled by period) — nothing said, facts as before', () => {
  const whole = [line('erp-bde-confirmations', 3), line('erp-material-lots', 2), RECIPE[3]!];
  assert.deepEqual(keyShortfall(REC, whole), []);
  assert.equal(withKeyShortfall(REC, whole), REC);
  assert.ok(labels(withKeyShortfall(REC, whole)).includes('good parts confirmed 30'));
});

test('F5 (b) the recipe says how many records of each system the record holds (the column showed 0 for every system)', () => {
  assert.deepEqual(withRecordCounts(RECIPE, REC).map((r) => [r.system, r.rows, r.inRecord]), [['erp-bde-confirmations', 5, 3], ['erp-material-lots', 2, 2], ['erp-production-orders', 1, 1], ['sim-v5-qms-inspections', 9495, 0]]);
});

test('F6 (a) "exactly one inspection lot … (accepted)" states ACCEPT 1 (nightly 20261208 lot trace); the pronoun "one" is no count', () => {
  const t = 'The machine is sgm-006, and exactly one inspection lot, QMLOT-A-sgm-06-2026-12-09T0130 (accepted), names this lot directly.\n| Inspection lot QMLOT-A-sgm-06-2026-12-09T0130: in-process, 1 piece, decision ACCEPT, closed |';
  assert.equal(decisionStated(t, 'ACCEPT', 1), true);
  assert.equal(decisionStated('The order is the one for article 14-0204-005; 3 lots were accepted.', 'ACCEPT', 3), true, 'TWIN: "the one for" binds nothing');
  assert.equal(decisionStated('Which one was rejected first is not known; 4 lots were rejected.', 'REJECT', 4), true, 'TWIN: "which one" binds nothing');
  assert.equal(decisionStated('Four of the five rejections fall in the last two hours.', 'REJECT', 5), true, '"the five rejections": a number after "the" still counts');
});

test('F7 entries without an id are told apart by their hub subject — never counted as one record of their system', () => {
  const e = (subject: string) => ({ informationObjectType: 'BdeConfirmation', object: { class: 'BdeConfirmation', id: null, sourceId: 'erp-bde-confirmations', subject }, data: {} });
  const rec = { entries: [e('business.f.w.BdeConfirmation.erp-bde-confirmations.created.A'), e('business.f.w.BdeConfirmation.erp-bde-confirmations.created.B'),
    e('business.f.w.BdeConfirmation.erp-bde-confirmations.created.C')] };
  const recipe = [line('erp-bde-confirmations', 3)];
  assert.deepEqual(withRecordCounts(recipe, rec).map((r) => r.inRecord), [3]);
  assert.deepEqual(keyShortfall(rec, recipe), []);
});
