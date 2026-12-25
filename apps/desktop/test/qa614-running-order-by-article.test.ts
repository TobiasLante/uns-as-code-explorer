// A breakdown question asks for the running order. Answers often name it as people on the shop floor do, by the article it makes ("the new
// order is for article 14-1300-036 … status Running"), not by its long number. The evaluation read the number only, so an order both answers
// had named scored as stated by neither. The article names the order only while it is the one order of the record that makes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck } from '../src/main/export-lane.ts';

const RUNNING = 'INHOUSE-PLN-MTS-V4141300036-202612241444', DONE = 'INHOUSE-PLN-MTS-V4140204004-202611131427';
const machineOf = (n: string) => (/^sgm-0*4$/.test(n) ? 'werk1.sgm-004' : undefined);
const order = (id: string, article: string, status: string) => ({ informationObjectType: 'ProductionOrder', object: { id }, data: { production_order_no: id, article_ref: article, machine_ref: 'sgm-004', status } });
const job = (id: string, status: string) => ({ informationObjectType: 'JobOrder', object: { id: `${id}.10` }, data: { job_order_no: `${id}.10`, workorder_ref: id, machine_ref: 'sgm-04', status } });
const conf = (no: string, id: string, article: string, at: string) => ({ informationObjectType: 'BdeConfirmation', object: { id: no }, data: { production_order_no: id, article_ref: article, machine_ref: 'sgm-04', actual_end_time: at } });
const ENTRIES = [
  order(RUNNING, '_V4_14-1300-036', 'Running'), order(DONE, '_V4_14-0204-004', 'Completed'), job(RUNNING, 'Running'), job(DONE, 'Completed'),
  conf('B1', DONE, '_V4_14-0204-004', '2026-12-24T16:14:00Z'), conf('B2', RUNNING, '_V4_14-1300-036', '2026-12-24T16:58:00Z'),
];
const check = (text: string, entries: unknown[] = ENTRIES) => factCheck(text, { anchor: { type: 'Machine', id: 'sgm-04' }, entries, complete: true }, machineOf).facts.map((f) => [f.label, f.expect, f.hit]);
const stated = (hit: boolean) => [['its running order', RUNNING, hit]];

// the rows of the two answers that speak of the order
const PLAIN = [
  '| The order that ran before the stop (article 14-0204-004, started 13 Nov) was marked Completed at 16:15:16, about 30 seconds after the stop. | ERP job orders | The job order is tied to the machine by the machine reference. |',
  '| The new order is for article 14-1300-036, 13,500 pieces planned. It has status Running, with 469 pieces produced so far. Its planned start was 14:45 and its re-planned start was 16:45:43, which matches the machine restart. | ERP production orders and job orders | The job order number matches the production order number. |',
].join('\n');
const PLANT = [
  '| At 16:14:51 the machine reported a new program and mould for part 14-1300-036, and the resin changed to PA66. | Machine signals | Same machine. |',
  '| A new order for part 14-1300-036 is on this machine and running, with partial confirmation. It was replanned to start at 16:45. | ERP job orders | Same equipment link. |',
].join('\n');

test('A1 the running order named by the one article it makes is stated', () => {
  assert.deepEqual(check(PLAIN), stated(true));
  assert.deepEqual(check(PLANT), stated(true));
  assert.deepEqual(check('The running order makes _V4_14-1300-036.'), stated(true), 'the article as the ERP writes it');
});

test('A2 TWIN: an article two orders of the record make names neither of them', () => {
  const twice = [...ENTRIES, order('INHOUSE-PLN-MTS-V4141300036-202612200900', '_V4_14-1300-036', 'Completed')];
  assert.deepEqual(check(PLAIN, twice), stated(false));
  assert.deepEqual(check(`Running order ${RUNNING}.`, twice), stated(true), 'its number still does');
});

test('A3 TWIN: the article alone, another order\'s article, or a denial does not state the running order', () => {
  for (const text of [
    'The mould for part 14-1300-036 was fitted at 16:14.',
    'The next order is for article 14-1300-036 and is planned for 16:45. The machine was running until 16:14.',
    'The running order is for article 14-0204-004.',
    'The order for 14-0204-004 was running until 16:14, then 14-1300-036 was set up.',
    'The order for article 14-1300-036 is not running yet.',
    'The running order is for article 036.',
  ]) assert.deepEqual(check(text), stated(false), text);
});
