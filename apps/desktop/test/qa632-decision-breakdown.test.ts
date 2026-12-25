// QA #632 (nightly on 634ad1e): the evaluation marked ✗ for "inspection lots decided ACCEPT 1" although the answer named the case's one lot
// with its decision ACCEPT. Another row of the answer broke down the 146 inspection lots of the whole order ("146: 130 in-process ACCEPT,
// 11 in-process REWORK, …"), and those counts were taken for a contradiction. Counts that add up to a total stated in the same line, which
// is not the case's own number of lots, speak of that other set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck } from '../src/main/export-lane.ts';

const rec = { anchor: { type: 'MaterialLot', id: 'CH-1' }, entries: [
  { informationObjectType: 'MaterialLot', object: { id: 'CH-1' }, path: [], data: { job_order_ref: 'PO-1.10' } },
  { informationObjectType: 'InspectionLot', object: { id: 'QMLOT-A-sgm-04-2026-12-24T2018' }, data: { material_lot_ref: 'CH-1', decision: 'ACCEPT' } },
] };
const accept = (text: string) => factCheck(text, rec, () => undefined).facts.find((f) => f.label === 'inspection lots decided ACCEPT')?.hit;
const named = 'Exactly one inspection lot names this lot: QMLOT-A-sgm-04-2026-12-24T2018, an in-process inspection with decision ACCEPT.';

test('the lot named with its decision counts beside a breakdown of the whole order', () => {
  assert.equal(accept(`${named}\n\n| Fact | Source |\n|---|---|\n| Inspection lots reached through the production run: 152 in the trace; the order's inspection lots on 24–25.12. count 146: 130 in-process ACCEPT, 11 in-process REWORK, 3 in-process REJECT, 1 first-article ACCEPT, 1 final ACCEPT | QMS |`), true);
});
test('a count with no such total still contradicts', () => {
  assert.equal(accept(`${named}\nFor this lot 5 were ACCEPT.`), false);
});
test('counts that do not add up to the stated total still contradict', () => {
  assert.equal(accept(`${named}\nThe order's lots count 146: 130 ACCEPT, 11 REWORK, 9 REJECT.`), false);
});
test('a breakdown alone, without the case\'s lot, states nothing about it', () => {
  assert.equal(accept('The order\'s inspection lots count 146: 130 ACCEPT, 13 REWORK, 3 REJECT.'), false);
});
