// The evaluation of the two answers on the texts Claude really writes: a decision count beside other numbers, one lot's decision given by the
// lot's id, a small number that stands in an answer by chance, and an ID an answer read in its own export. Each form has its twin with a
// wrong number or a made-up ID, which must stay unstated.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimCheck, decisionStated, factCheck } from '../src/main/export-lane.ts';
import { idsInFiles } from '../src/main/compare-run.ts';

const EXPORT_8D = [
  'The order has 463 inspection lots (396 accepted, 44 reworked, 23 rejected) and 23 auto-generated NCRs, one for each rejected lot.',
  '| D3 rejected lots, all 23: 22 Dec at 08:55, 09:25 and 22:29; 23 Dec at 00:05, 00:54 and 22:08. | QMS inspections | The order is named on the inspection lot. |',
  '- **Reject clustering:** 23 rejects among 463 samples (5.0%) is the reject rate, but there is no way to say whether that is high compared with before. Rejects are spread over 22–23 Dec.',
].join('\n');
const PLANT_8D = [
  '| 184 inspection lots, all in-process, with a sample of 1 each: 152 ACCEPT, 20 REWORK, 12 REJECT. All were tested on sgm-005. | QMS inspections |',
  '| The 12 REJECT lots are QMLOT-A-sgm-05-2026-12-22 at 0855, 0925 and 2229 (times UTC). | QMS inspections |',
  '| Rejects cluster in the 14:43–17:32 stretch (5 of 12) and through the day. | QMS NCR export |',
  '- hold the 12 rejected lots and the 20 rework lots, plus the lots between the first reject (08:55) and the last (22:29).',
].join('\n');

test('a count written with its decision is stated, whatever other numbers stand near the same word elsewhere', () => {
  assert.equal(decisionStated(EXPORT_8D, 'REJECT', 23), true);
  assert.equal(decisionStated(PLANT_8D, 'REJECT', 12), true);
  assert.equal(decisionStated('Of these, 12 of 184 inspection lots on the order were rejected, which is 6.5%.', 'REJECT', 12), true);
  assert.equal(decisionStated('| decision | lots |\n|---|---|\n| REJECT | 12 | 6.5% |', 'REJECT', 12), true);
});

test('TWIN: a wrong count stays unstated', () => {
  for (const n of [5, 22, 24, 44, 396, 463]) assert.equal(decisionStated(EXPORT_8D, 'REJECT', n), false, `REJECT ${n}`);
  for (const n of [5, 1, 20, 184, 855]) assert.equal(decisionStated(PLANT_8D, 'REJECT', n), false, `REJECT ${n}`);
  assert.equal(decisionStated('23 rejected in the table; in total 21 rejected.', 'REJECT', 23), false, 'two counts that differ');
  assert.equal(decisionStated('12 of 184 inspection lots were rejected.', 'REJECT', 184), false, 'the whole is not the count');
  assert.equal(decisionStated('32 of those inspection lots were not accepted.', 'ACCEPT', 32), false, 'denied');
  assert.equal(decisionStated('Rejected lots: 22 Dec at 08:55.', 'REJECT', 22), false, 'a day is no count');
  assert.equal(decisionStated('The order made 23 rejected parts.', 'REJECT', 24), false);
});

const LOT = 'CH-05-063', Q = 'QMLOT-A-05-2026-12-23T2351';
const oneLot = { anchor: { type: 'MaterialLot', id: LOT }, entries: [
  { informationObjectType: 'MaterialLot', object: { id: LOT }, path: [], data: { job_order_ref: 'PO-1.10' } },
  { informationObjectType: 'InspectionLot', object: { id: Q }, data: { material_lot_ref: LOT, decision: 'ACCEPT' } },
] };
const facts = (text: string, rec: Record<string, unknown> = oneLot) => Object.fromEntries(factCheck(text, rec, () => undefined).facts.map((f) => [f.label, f.hit]));
const RUN = `One inspection lot names this lot directly: ${Q}, an in-process inspection with decision ACCEPT. The QMS has 466 inspection lots in all for the production run that made it, tied to the run, not to this lot.\n`
  + '| The run\'s response has 466 inspection lots in the QMS. Of these, 399 are ACCEPT, 44 REWORK and 21 REJECT, all in-process. | QMS inspections |';

test('the decision of the case\'s one lot given by the lot\'s id states it, also beside the counts of the whole run', () => {
  assert.deepEqual(facts(RUN), { 'number of inspection lots': true, 'inspection lots decided ACCEPT': true });
  assert.deepEqual(facts(`One inspection lot, ${Q} (ACCEPT), names the lot directly.`), { 'number of inspection lots': true, 'inspection lots decided ACCEPT': true });
  assert.equal(facts(`| Inspection lot ${Q}: in-process, test plan ad hoc, sample size 1, decision ACCEPT, closed, 22 Dec 2026 23:58 UTC |`)['inspection lots decided ACCEPT'], true);
});

test('TWIN: another decision, another lot, a denied decision or a contradicting count does not state it', () => {
  const hit = (t: string) => facts(t)['inspection lots decided ACCEPT'];
  assert.equal(hit(`One inspection lot, ${Q} (REJECT), names the lot directly.`), false);
  assert.equal(hit('Inspection lot QMLOT-A-05-2026-12-23T9999 (ACCEPT), names the lot directly.'), false);
  assert.equal(hit(`Inspection lot ${Q} was not yet given the decision ACCEPT.`), false);
  assert.equal(hit(`Inspection lot ${Q} has decision ACCEPT. For this lot 3 were accepted.`), false);
  assert.equal(hit(`${Q} is the inspection lot. The run has 466 inspection lots, 399 ACCEPT.`), false, 'the run\'s count is not the lot\'s decision');
});

test('a small number of lots or parts counts only beside its noun, not as a sample size or an operation', () => {
  const n = (t: string) => facts(t)['number of inspection lots'];
  assert.equal(n('The run has 466 inspection lots, each with sample size 1, on operation 1.'), false);
  assert.equal(n('3 inspection lots belong to it, sample size 1.'), false);
  assert.equal(n('Inspection lots: 1, sample size 5.'), true);
  assert.equal(n('| Inspection lots | Machines |\n|---|---|\n| 1 | 2 |'), true, 'under its column');
  assert.equal(n('| Inspection lots | Machines |\n|---|---|\n| 2 | 1 |'), false, 'under another column');
  assert.equal(n(`Inspection lot ${Q} belongs to it.`), true, 'the only lot, named');
  const order = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: [
    { informationObjectType: 'ProductionOrder', object: { id: 'PO-1' }, path: [], data: { order_no: 'PO-1' } },
    { informationObjectType: 'BdeConfirmation', object: { id: 'C-1' }, data: { order_no: 'PO-1', good_qty: 400, scrap_qty: 2 } },
    ...['L-1', 'L-2'].map((id) => ({ informationObjectType: 'MaterialLot', object: { id }, data: { order_no: 'PO-1' } })),
  ] };
  assert.deepEqual(facts('400 good parts and 2 scrap in 2 material lots.', order), { 'number of material lots': true, 'good parts confirmed': true, 'scrap confirmed': true });
  assert.deepEqual(facts('400 good parts and 5 scrap in 7 lots on 2 machines.', order), { 'number of material lots': false, 'good parts confirmed': true, 'scrap confirmed': false });
});

const dir = mkdtempSync(join(tmpdir(), 'ux-given-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('an ID the lane read in its own files is not made up; a mistyped one, or a part of a longer ID, is', async () => {
  writeFileSync(join(dir, 'sim-v5-qms-ncr.csv'), 'ncr_id,inspection_lot_ref\r\nNCR-AUTO-QMLOT-A-05-2026-12-22T0348,"QMLOT-A-05-2026-12-22T0348"\r\nNCR-AUTO-QMLOT-A-05-2026-12-22T0500,\r\n');
  writeFileSync(join(dir, 'own-notes.txt'), 'QMLOT-A-05-2026-12-22T0777\n');
  const given = (ids: readonly string[]) => idsInFiles(dir, ['not-there.csv', 'sim-v5-qms-ncr.csv'], ids);
  const text = 'NCR for lot QMLOT-A-05-2026-12-22T0348, lots QMLOT-A-05-2026-12-22T034, QMLOT-A-05-2026-12-22T0500, QMLOT-A-05-2026-12-22T0999 and QMLOT-A-05-2026-12-22T0777.';
  const c = await claimCheck(text, oneLot, async () => false, undefined, given);
  assert.deepEqual(c.unrelated, ['QMLOT-A-05-2026-12-22T0348']);
  assert.deepEqual(c.unknown, ['QMLOT-A-05-2026-12-22T034', 'QMLOT-A-05-2026-12-22T0500', 'QMLOT-A-05-2026-12-22T0777', 'QMLOT-A-05-2026-12-22T0999'], 'a file the lane was not given proves nothing');
});
