// K1 night 3 (04.12.2026, review of 20261203T230035-explorer-nightly-7343dbc): the evaluation marked ✓ for "inspection lots decided REWORK 4"
// on the + UNS-as-Code side while that answer said "105 accepted, 5 rework and 5 rejected" — the 4 stood elsewhere in the answer and "rework"
// elsewhere too. A decision count is stated only when the number stands WITH the decision word, and an answer that binds another number to
// it does not state it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck } from '../src/main/export-lane.ts';

const lots = (d: string, n: number, from: number) => Array.from({ length: n }, (_, i) => ({ informationObjectType: 'InspectionLot', object: { id: `Q-${from + i}` }, data: { material_lot_ref: 'CH-1', decision: d } }));
const rec = { anchor: { type: 'MaterialLot', id: 'CH-1' }, entries: [
  { informationObjectType: 'MaterialLot', object: { id: 'CH-1' }, path: [], data: { job_order_ref: 'PO-1.10' } },
  ...lots('ACCEPT', 3, 0), ...lots('REWORK', 4, 10), ...lots('REJECT', 1, 20),
] };
const dec = (text: string) => Object.fromEntries(factCheck(text, rec, () => undefined).facts.filter((f) => f.label.startsWith('inspection lots decided ')).map((f) => [f.label.split(' ').at(-1), f.hit]));

test('D1 night 3: "5 rework" while the record holds 4 is no hit, though a 4 and the word rework stand elsewhere', () => {
  const t = '8 inspection lots: 3 accepted, 5 rework and 1 rejected. Rework lots: …T2015, T2040, T2113, T2133, and one more; 4 machines ran.';
  assert.deepEqual(dec(t), { ACCEPT: true, REJECT: true, REWORK: false });
});

test('D2 the count with its decision word is a hit — before it, after it, in a table row', () => {
  assert.equal(dec('Of 8 inspection lots, 4 sent to rework.').REWORK, true);
  assert.equal(dec('Decisions: rework 4, accept 3, reject 1.').REWORK, true);
  assert.deepEqual(dec('| decision | lots |\n|---|---|\n| ACCEPT | 3 |\n| REWORK | 4 |\n| REJECT | 1 |'), { ACCEPT: true, REJECT: true, REWORK: true });
  assert.equal(dec('1 inspection lot rejected, 3 accepted, 4 rework.').REWORK, true);
});

test('D3 numbers inside IDs, times, dates and percentages are no count; "non-accepted" is not the decision ACCEPT', () => {
  assert.equal(dec('Rework: lots QMLOT-4, T2040 at 19:04 on 2026-11-04.').REWORK, false);
  assert.equal(dec('4 % rework rate.').REWORK, false);
  assert.equal(dec('Out of 5 non-accepted of 8 lots checked, 3 accepted.').ACCEPT, true);
});

test('D4 an answer that binds two different numbers to the same decision does not state it', () => {
  assert.equal(dec('4 rework lots in the table; in total 5 rework.').REWORK, false);
});
