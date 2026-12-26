// QA review of 0.3.10 (#665 #666 #667, 26.12.2026): the evaluation marked facts wrong that the answers of the journey's 8D report state, and the line above
// the answers named every machine signal without a message
//  (a) REWORK 12: "154 scrap parts and 0 rework" is the sum of the confirmations' parts, it was counted as "0 lots decided REWORK"
//  (b) ACCEPT 105: "124 inspection lots (7 rejected, 12 sent to rework, the rest accepted)" gives the 105 in words
//  (c) NCR 7: "7 automatic nonconformance reports" was looked for only under the short name
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionStated, factCheck } from '../src/main/export-lane.ts';
import { signalsStepDetail } from '../src/main/signals-export.ts';

// the sentences of both answers (state-0.json) that speak of lots, rework and reports
const PLANT = [
  "The order ran on one machine, the injection moulding machine sgm-001 (the ERP calls it sgm-01), at operation 10 only. Its 1,045 confirmations add up to 14,310 good parts, 154 scrap parts and 0 rework. Of the 124 inspection lots that name the order, 105 are ACCEPT and 12 are REWORK. The decision of the other 7 could not be counted, but the QMS raised 7 automatic NCRs from lots it calls REJECT. The order is still running, so these are interim figures.",
  "| Good parts 14,310, scrap 154, rework 0, from 1,045 confirmations. Only operation 10 exists, so no part is counted twice. | ERP confirmations | The confirmations name the order. The ERP segment response shows the same totals (14,310 and 154). |",
  "| 124 inspection lots name the order, all in-process lots on sgm-001. Decisions counted: 105 ACCEPT and 12 REWORK, all decided. The other 7 lots could not be counted by decision. | QMS inspections | The lots name the order as a value only. No confirmation ties them to it, so the tie is not proven. |",
  "| 7 NCRs, all automatic, category UR-CRITICAL-FAIL. Each comes from a REJECT lot: QMLOT-A-sgm-01-2026-12-25T2204, T2315, T2325, T2333, T2340, and 2026-12-26T0313 and T0329. | QMS NCRs | Each NCR is proven to its inspection lot. The lot-to-order tie is by value only. |",
  "- Hold the 12 REWORK lots and the 7 REJECT lots by key.",
].join('\n');
const PLAIN = [
  "The order ran on one machine, the \"sgm\" moulding machine (sgm-01 in the planning records, sgm-001 in the confirmations). Its 1,045 confirmations add up to 14,310 good parts and 154 scrap parts against 16,200 planned. The quality system holds 124 inspection lots for it (7 rejected, 12 sent to rework, the rest accepted) and 7 automatic nonconformance reports, one for each rejected lot.",
  "| Inspection lots: 124, all in-process and all decided. 7 REJECT (22:04, 23:15, 23:25, 23:33 and 23:40 on 25 Dec; 03:13 and 03:29 on 26 Dec). 12 REWORK. The remaining 105 are by subtraction, and I did not read each one. | QMS inspections | The inspection lot names the order and the machine. Each also names a material lot from the same run, so it can be tied back to the ERP lots. |",
  "| Nonconformance reports: 7, all automatic, all for critical user-requirement failures. They match the 7 rejected lots one to one. | QMS nonconformance reports | The report names the rejected inspection lot. The reports carry no order number, so this link goes through the inspection lot. |",
  "D2 (problem): critical-requirement rejects in 7 of 124 in-process lots (5.6%) and rework in 12 (9.7%). Scrap is 154 of 14,464 parts, or about 1.1%.",
  "D3 (containment): the 7 rejected lots and 12 rework lots need confirming as held. Their lot numbers are in the quality system export. The stock status of the parts is not in these records, so containment cannot be confirmed.",
].join('\n');

const lot = (i: number, decision: string) => ({ informationObjectType: 'InspectionLot', object: { id: `QMLOT-${i}` }, data: { inspection_lot: `QMLOT-${i}`, order_no: 'PO-1', decision } });
const ncr = (i: number) => ({ informationObjectType: 'OperationsEvent', object: { id: `NCR-${i}` }, data: { ncr_no: `NCR-${i}`, inspection_lot: `QMLOT-${i}` } });
/** the case of the journey: 124 lots, 7 REJECT with a report each, 12 REWORK, the rest ACCEPT */
const record = (rework = 12, reject = 7) => ({ anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: [
  ...Array.from({ length: 124 }, (_, i) => lot(i, i < reject ? 'REJECT' : i < reject + rework ? 'REWORK' : 'ACCEPT')), ...Array.from({ length: reject }, (_, i) => ncr(i))] });
const missed = (text: string, rec: Record<string, unknown>) => factCheck(text, rec, () => undefined).facts.filter((f) => !f.hit).map((f) => `${f.label} ${f.expect}`);

test('#665 #666 both answers of the journey state the lots, their decisions and the reports', () => {
  assert.deepEqual(factCheck(PLAIN, record(), () => undefined).facts.map((f) => f.label), ['number of inspection lots', 'inspection lots decided ACCEPT', 'inspection lots decided REJECT', 'inspection lots decided REWORK', 'nonconformance reports (NCR)']);
  assert.deepEqual([missed(PLANT, record()), missed(PLAIN, record())], [[], []]);
});
test('#665 #666 TWIN: the same answers against a case with other numbers', () => {
  assert.deepEqual(missed(PLANT, record(11, 8)), ['inspection lots decided REJECT 8', 'inspection lots decided REWORK 11', 'nonconformance reports (NCR) 8']);
  assert.deepEqual(missed(PLAIN, record(11, 7)), ['inspection lots decided ACCEPT 106', 'inspection lots decided REWORK 11']);
});
test('#665 parts are no lots; where only parts are counted they are all there is', () => {
  assert.equal(decisionStated('12 lots went to rework. The confirmations add up to 154 scrap parts and 0 rework.', 'REWORK', 12), true);
  assert.equal(decisionStated('12 lots went to rework. The confirmations add up to 154 scrap parts and 0 rework.', 'REWORK', 0), false);
  assert.equal(decisionStated('12 lots went to rework, later 9 lots went to rework.', 'REWORK', 12), false, 'two counts of lots contradict each other');
});
test('#666 the rest in words counts only with the number of all lots and every other decision beside it', () => {
  const facts = (t: string) => missed(t, record()).includes('inspection lots decided ACCEPT 105');
  assert.equal(facts('The 124 inspection lots: 7 rejected, 12 rework, the remaining lots were accepted.'), false);
  assert.equal(facts('7 rejected, 12 rework, the rest accepted.'), true, 'the number of all lots is not given');
  assert.equal(facts('124 inspection lots: 7 rejected, the rest accepted.'), true, 'the 12 REWORK are missing: 117 is told');
});
test('#667 the preparation counts the signals without a message, the notes file names them', () => {
  assert.equal(signalsStepDetail(4027, ['sgm-001: not complete: Act_Amount_Alarm: no message in the window; Act_Amount_ColourPurge: no message in the window; Act_Status_Phase: stretches cut at 3016 to fit 261120 bytes']),
    '4,027 rows — sgm-001: 2 signals without a message in this time, 1 signal not complete');
  assert.equal(signalsStepDetail(0, ['sgm-04: UNS-as-Code did not answer']), '0 rows — not complete: sgm-04: UNS-as-Code did not answer');
});
