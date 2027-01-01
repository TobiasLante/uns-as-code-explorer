// QA review of the nightly of 28.12.2026 (#695 #696): the evaluation missed decisions that both answers state in a row of their facts table —
// each lot's own decision after a full stop inside the row, and the decisions of all lots broken down by the kind of lot
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck } from '../src/main/export-lane.ts';

type Lot = [id: string, decision: string];
const check = (text: string, lots: Lot[]) => {
  const entries = lots.map(([id, decision]) => ({ informationObjectType: 'InspectionLot', object: { id }, data: { inspection_lot: id, material_lot: 'LOT-7', decision } }));
  const facts = factCheck(text, { anchor: { type: 'MaterialLot', id: 'LOT-7' }, entries }, () => undefined).facts;
  return Object.fromEntries(facts.filter((f) => f.label.startsWith('inspection lots decided')).map((f) => [f.label.split(' ').at(-1)!, f.hit]));
};

const three: Lot[] = [['FALOT-ART-1', 'ACCEPT'], ['QMLOT-A-1', 'ACCEPT'], ['QMLOT-P-1', 'REWORK']];
const rows = (a: string, b: string, c: string) => `The in-process lot has the result REWORK and covers 16,201 pieces.\n\n| Fact | Source |\n|---|---|\n`
  + `| Inspection lot 1 is the first-article lot FALOT-ART-1. The sample size is 2 and the result is ${a}. | QMS |\n`
  + `| Inspection lot 2 is the ad-hoc lot QMLOT-A-1. The sample size is 1 and the result is ${b}. | QMS |\n`
  + `| Inspection lot 3 is the in-process lot QMLOT-P-1. It covers 16,201 pieces, the sample size is 315, and the result is ${c}. | QMS |\n`;
test('#695 a lot and its decision in one row of a table belong together, also across a full stop', () => {
  assert.deepEqual(check(rows('ACCEPT', 'ACCEPT', 'REWORK'), three), { ACCEPT: true, REWORK: true });
  assert.equal(check(rows('ACCEPT', 'REJECT', 'REWORK'), three)['ACCEPT'], false, 'TWIN: one lot with another decision');
  assert.equal(check(rows('ACCEPT', 'not ACCEPT', 'REWORK'), three)['ACCEPT'], false, 'TWIN: denied');
  assert.equal(check('Lot FALOT-ART-1 and lot QMLOT-A-1 belong to it. Another lot is decided ACCEPT.', three)['ACCEPT'], false, 'TWIN: running text keeps its sentences');
});

const many: Lot[] = [...Array.from({ length: 121 }, (_, i): Lot => [`A-${i}`, 'ACCEPT']), ...Array.from({ length: 7 }, (_, i): Lot => [`J-${i}`, 'REJECT']), ...Array.from({ length: 16 }, (_, i): Lot => [`W-${i}`, 'REWORK'])];
const byKind = (accept: number, rework = 16) => `Its 144 inspection lots include 7 rejects, with ${rework} more lots decided REWORK.\n\n| Fact | Source | How it is linked |\n|---|---|---|\n`
  + `| Good parts: 16,201. Scrap: 175. Rework: 0. These are summed over 1,183 confirmations. | ERP confirmations | The confirmations name the order. |\n`
  + `| Inspection lots: 144. Decisions: ${accept} in-process ACCEPT, ${rework} in-process REWORK, 7 in-process REJECT, 1 first-article ACCEPT, 1 final ACCEPT. All were on sgm-001. | QMS inspections | Each lot names the order. |\n`;
test('#696 the decisions of all lots by the kind of lot add up, and the reworked parts of another row are no lots', () => {
  assert.deepEqual(check(byKind(119), many), { ACCEPT: true, REJECT: true, REWORK: true });
  assert.equal(check(byKind(118), many)['ACCEPT'], false, 'TWIN: the kinds do not add up to all lots');
  const wrong = check(byKind(120, 15), many);
  assert.equal(wrong['ACCEPT'], false, 'TWIN: adds up, but with another number of accepted lots');
  assert.equal(wrong['REWORK'], false, 'TWIN: another number of reworked lots');
  assert.equal(check('| Inspection lots: 144. Rework: 0. | QMS |', many)['REWORK'], false, 'TWIN: a row about lots');
});
