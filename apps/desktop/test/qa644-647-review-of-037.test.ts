// QA journey and review of 0.3.7 (25.12.2026):
//   #644 the breakdown question said "15 of the 41 production orders": the work record collects the orders its confirmations of the period
//        name (the specification's `via`), the ERP queried by the machine gives every order it ever ran — the 15 were all there were
//   #645 ✗ for ACCEPT 132, REJECT 9 and REWORK 11 although the answer said "152 inspection lots for it: 132 accepted, 11 rework and 9
//        rejected": a second row counted the in-process lots only, another one the parts without rework
//   #646 ✗ for "number of inspection lots 1" although the answer said "Only one of them, <the lot>, names this lot itself"
//   #647 a red "26 of 27 IT sources send nothing" while the broker was still being read
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck, keyShortfall, recordTimeFields, recordViaSources, userExports } from '../src/main/export-lane.ts';
import { brokerReadInPart } from '../src/main/handlers.ts';

const BDE = 'erp-bde-confirmations', ORD = 'erp-production-orders', JOB = 'erp-job-orders';
const spec = { workRecordSpecificationID: 'breakdown', times: { BdeConfirmation: 'actual_end_time' },
  informationObjectTypes: [{ type: 'BdeConfirmation' }, { type: 'ProductionOrder', via: ['BdeConfirmation'] }, { type: 'JobOrder' }] };
const site = { files: [{ path: 'sites/w/work-records/breakdown.json', json: spec }],
  sources: [[BDE, 'BdeConfirmation'], [ORD, 'ProductionOrder'], [JOB, 'JobOrder']].map(([sourceId, p]) => ({ sourceId: sourceId!, json: { profileRef: `SMProfile-${p}` } })) };
const profiles = ['BdeConfirmation', 'ProductionOrder', 'JobOrder'].map((p) => ({ profileId: `SMProfile-${p}`, json: { kgNodeLabel: p } }));
const from = Date.parse('2026-12-11T00:00:00Z'), to = Date.parse('2026-12-13T00:00:00Z'), now = Date.parse('2026-12-25T00:00:00Z');
const conf = (id: string, at: string, order: string) => ({ sourceId: BDE, id, data: { machine_ref: 'cnc-02', actual_end_time: at, production_order_no: order } });
const order = (id: string) => ({ sourceId: ORD, id, data: { machine_ref: 'cnc-02', production_order_no: id } });
const pool = [conf('B1', '2026-12-11T01:00:00Z', 'O1'), conf('B2', '2026-12-12T01:00:00Z', 'O2'), conf('B3', '2026-12-20T01:00:00Z', 'O3'), order('O1'), order('O2'), order('O3'), order('O4')];
const period = () => ({ from, to, timeField: recordTimeFields(site, profiles, 'breakdown'), via: recordViaSources(site, profiles, 'breakdown') });
const record = (...orders: string[]) => ({ entries: [...['B1', 'B2'].map((id) => ({ informationObjectType: 'BdeConfirmation', object: { id, sourceId: BDE } })),
  ...orders.map((id) => ({ informationObjectType: 'ProductionOrder', object: { id, sourceId: ORD } }))] });

test('#644 the systems reached through a dated one come from the specification', () => {
  assert.deepEqual([...recordViaSources(site, profiles, 'breakdown')], [[ORD, [BDE]]]);
  assert.equal(recordViaSources(site, profiles, 'other').size, 0);
});
test('#644 the orders of the period are the ones its confirmations name', () => {
  const { recipe, files } = userExports([BDE, ORD], ['cnc-02'], now, pool, undefined, period());
  assert.deepEqual(recipe.map((r) => [r.system, r.rows, r.asked]), [[BDE, 3, 2], [ORD, 4, 2]]);
  assert.equal(files.find((f) => f.name === `${ORD}.csv`)!.rows, 4, 'the export keeps every row');
  assert.deepEqual(keyShortfall(record('O1', 'O2'), recipe), []);
});
test('#644 an order of the period that is missing is still said', () => {
  const { recipe } = userExports([BDE, ORD], ['cnc-02'], now, pool, undefined, period());
  assert.deepEqual(keyShortfall(record('O1'), recipe), [`not all entries came: ProductionOrder: the work record holds 1 of the 2 records ${ORD} gives for "cnc-02" in its period`]);
});
test('#644 without the confirmations every order counts, as before', () => {
  const { recipe } = userExports([ORD], ['cnc-02'], now, pool, undefined, period());
  assert.equal(recipe[0]!.asked, undefined);
});

const lots = (n: number, decision: string, p: string) => Array.from({ length: n }, (_, i) => ({ informationObjectType: 'InspectionLot', object: { id: `QMLOT-${p}-${i}` }, data: { decision, production_order_no: 'PO-1' } }));
const order8d = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: [...lots(132, 'ACCEPT', 'A'), ...lots(11, 'REWORK', 'W'), ...lots(9, 'REJECT', 'R')] };
const decided = (text: string) => ['ACCEPT', 'REJECT', 'REWORK'].map((d) => factCheck(text, order8d, () => undefined).facts.find((f) => f.label === `inspection lots decided ${d}`)?.hit);
const short = '1. Short answer\nThe quality system holds 152 inspection lots for it: 132 accepted, 11 rework and 9 rejected.';
const rows = '\n| Good parts 13,507, scrap 173, rework 0 across the 932 confirmations. | ERP |\n| Inspection lots: 152 in total. In-process lots are 130 accept, 11 rework and 3 reject in the plant-model count. | QMS |';
test('#645 a breakdown that adds up to all lots of the case states the decisions', () => {
  assert.deepEqual(decided(short + rows), [true, true, true]);
});
test('#645 a breakdown with a wrong number states nothing', () => {
  assert.deepEqual(decided('It has 152 inspection lots: 130 accepted, 11 rework and 11 rejected.'), [false, false, true]);
  assert.deepEqual(decided(`In-process lots are 130 accept, 11 rework and 3 reject.`), [false, false, true]);
});
test('#645 two different breakdowns of all lots contradict each other', () => {
  assert.deepEqual(decided(`${short}\nIn the export the 152 lots are 130 accepted, 11 rework and 11 rejected.`), [false, false, true]);
});

const LOT = 'QMLOT-A-cnc-01-013765';
const trace = { anchor: { type: 'MaterialLot', id: 'CH-1' }, entries: [{ informationObjectType: 'MaterialLot', object: { id: 'CH-1' }, path: [], data: {} }, { informationObjectType: 'InspectionLot', object: { id: LOT }, data: { material_lot_ref: 'CH-1', decision: 'ACCEPT' } }] };
const one = (text: string) => factCheck(text, trace, () => undefined).facts.find((f) => f.label === 'number of inspection lots')?.hit;
test('#646 the one lot of several that names the case\'s lot is the count', () => {
  assert.equal(one(`Five inspection lots are tied to it through the order. Only one of them, ${LOT}, names this lot itself.`), true);
});
test('#646 the same words about another lot, or about its decision, are no count', () => {
  assert.equal(one('Five inspection lots are tied to it. Only one of them, QMLOT-A-cnc-01-099999, names this lot itself.'), false);
  assert.equal(one(`Five inspection lots belong to this lot. Only one of them, ${LOT}, was accepted.`), false);
  assert.equal(one(`Five inspection lots belong to it. One of them, ${LOT}, does not name this lot.`), false);
});

test('#647 a broker still being read is read in part', () => {
  const scan = (state: 'scanning' | 'done') => ({ state, streams: 4, done: 1, read: 20755 });
  assert.equal(brokerReadInPart({ scan: scan('scanning'), partial: [] }), true);
  assert.equal(brokerReadInPart({ scan: scan('done'), partial: [] }), false);
  assert.equal(brokerReadInPart({ scan: scan('done'), partial: [{}] }), true);
  assert.equal(brokerReadInPart({}), false, 'a connection without a scan reads everything it subscribes to');
  assert.equal(brokerReadInPart(undefined), false);
});
