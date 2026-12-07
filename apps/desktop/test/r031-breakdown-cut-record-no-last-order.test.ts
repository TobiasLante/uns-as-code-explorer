// K1 night 2 QA review (fix/030-k1-night1-stall @ 690ef3a, question "sgm-01 stopped, 48 hours before the stop"): the work record came
// incomplete (walk stopped at the time budget: 0 confirmations, 0 production orders, 8 job orders from September–October), and the
// evaluation scored "its last order CO-2026-09-24-…" for both answers — an order two months old that neither answer had reason to name.
// The newest entry of a record whose walk stopped is not the machine's last order: what came after the cut is missing. The rule the counts
// already follow ("a record UNSaC calls incomplete gives no counts") holds for the last order too. A job order the ERP gives as Running is
// still the running order, however far the walk came.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck } from '../src/main/export-lane.ts';

const m = (n: string) => (/^sgm-0*1$/.test(n) ? 'werk1.sgm-001' : undefined);
const jobs = [
  { informationObjectType: 'JobOrder', object: { id: 'CO-SEP.10' }, data: { machine_ref: 'sgm-01', production_order_no: 'CO-SEP', status: 'Completed', actual_end_time: '2026-09-24T11:09:25Z' } },
  { informationObjectType: 'JobOrder', object: { id: 'CO-OCT.10' }, data: { machine_ref: 'sgm-01', production_order_no: 'CO-OCT', status: 'Cancelled', actual_end_time: '2026-10-02T08:00:00Z' } },
];

test('B1 a breakdown record whose walk stopped gives no "last order" — the newest entry that came is not the last one', () => {
  const r = { anchor: { type: 'Machine', id: 'sgm-01' }, entries: jobs, counts: { BdeConfirmation: 0, ProductionOrder: 0, JobOrder: 2 }, complete: false,
    notes: ['walk stopped after 17016 ms (time budget): BdeConfirmation, ProductionOrder not read'] };
  const f = factCheck('The order completed at 06:33 on 2 December; a new order was released at 06:34.', r, m);
  assert.deepEqual(f.facts.map((x) => [x.label, x.expect]), []);
});

test('B2 an incomplete record without the walk note (complete false, no type named short) gives no "last order" either', () => {
  const r = { anchor: { type: 'Machine', id: 'sgm-01' }, entries: jobs, complete: false };
  assert.deepEqual(factCheck('No order in the window.', r, m).facts.map((x) => x.label), []);
});

test('B3 a job order in status Running is the running order even in a record whose walk stopped', () => {
  const r = { anchor: { type: 'Machine', id: 'sgm-01' }, complete: false, notes: ['walk stopped after 17016 ms (time budget)'], entries: [...jobs,
    { informationObjectType: 'JobOrder', object: { id: 'CO-RUN.10' }, data: { machine_ref: 'sgm-01', production_order_no: 'CO-RUN', status: 'Running', actual_start_time: '2026-12-01T14:54:00Z' } }] };
  assert.deepEqual(factCheck('Running order CO-RUN.', r, m).facts.map((x) => [x.label, x.expect, x.hit]), [['its running order', 'CO-RUN', true]]);
});

test('B4 a complete record keeps the rule of 24.11.: no confirmation, the newest job order\'s order is the last order', () => {
  const r = { anchor: { type: 'Machine', id: 'sgm-01' }, entries: jobs, complete: true };
  assert.deepEqual(factCheck('Its last order CO-OCT was cancelled.', r, m).facts.map((x) => [x.label, x.expect, x.hit]), [['its last order', 'CO-OCT', true]]);
});
