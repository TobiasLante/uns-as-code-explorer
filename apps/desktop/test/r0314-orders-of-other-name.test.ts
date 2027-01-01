// QA journey v0.3.13 (30.12.2026), breakdown question: "the work record holds 6 of the 7 records erp-production-orders gives for "cnc-03"".
// The ERP books this machine's confirmations under another name (cnc-mtc-02): the export by "cnc-03" held the orders but no confirmation, so
// every order there ever was counted as one of the period. The work record's own confirmations say which orders the period had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportPool, keyShortfall, userExports } from '../src/main/export-lane.ts';

const BDE = 'erp-bde-confirmations', ORD = 'erp-production-orders';
const from = Date.parse('2026-12-28T00:00:00Z'), to = Date.parse('2026-12-30T00:00:00Z'), now = Date.parse('2026-12-30T12:00:00Z');
const order = (id: string) => ({ sourceId: ORD, id, data: { dispatch_machine: 'cnc-03', production_order_no: id } });
const conf = (id: string, at: string, no: string) => ({ informationObjectType: 'BdeConfirmation', object: { id, sourceId: BDE }, data: { machine_ref: 'cnc-mtc-02', actual_end_time: at, production_order_no: no } });
const confirmations = [conf('B1', '2026-12-28T01:00:00Z', 'O1'), conf('B2', '2026-12-29T01:00:00Z', 'O2'), conf('B3', '2026-12-20T01:00:00Z', 'O3')];
const held = (...ids: string[]) => ids.map((id) => ({ informationObjectType: 'ProductionOrder', object: { id, sourceId: ORD }, data: { production_order_no: id } }));
const recipeFor = (entries: readonly unknown[]) => userExports([BDE, ORD], ['cnc-03'], now, exportPool(entries, [], ['O1', 'O2', 'O3', 'O4'].map(order)), undefined,
  { from, to, timeField: new Map([[BDE, 'actual_end_time']]), via: new Map([[ORD, [BDE]]]), entries }).recipe;

test('the orders of the period are the ones the record\'s confirmations name when the export holds none', () => {
  const entries = [...confirmations, ...held('O1', 'O2')], recipe = recipeFor(entries);
  assert.deepEqual(recipe.map((r) => [r.system, r.rows, r.asked]), [[BDE, 0, undefined], [ORD, 4, 2]]);
  assert.deepEqual(keyShortfall({ entries }, recipe), []);
});
test('an order of the period the record misses is still said', () => {
  const entries = [...confirmations, ...held('O1')];
  assert.deepEqual(keyShortfall({ entries }, recipeFor(entries)), [`not all entries came: ProductionOrder: the work record holds 1 of the 2 records ${ORD} gives for "cnc-03" in its period`]);
});
test('a record without confirmations: every order counts, as before', () => {
  assert.equal(recipeFor(held('O1')).find((r) => r.system === ORD)!.asked, undefined);
});
