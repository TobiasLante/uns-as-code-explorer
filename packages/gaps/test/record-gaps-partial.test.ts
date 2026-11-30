// UX-P10C oracle: a key that finds nothing is only "broken" when its target was read in full. When the broker was read only in
// part for the target source (the newest share of a kind on a big hub), the key is unchecked — on the hub, 15 of 15 sampled
// "missing" production orders were on the broker. Hand-made model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Model, JsonObject, Source } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import { recordGaps } from '../src/index.ts';

const S = (sourceId: string, profileRef: string, columns: [string, string][], edges: JsonObject[] = []): Source =>
  ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, profileRef, columnMappings: columns.map(([column, smAttribute]) => ({ column, smAttribute })), edges } });
const M: Model = {
  tag: { name: 'unsac/3.0.0', version: '3.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' }, Line: { key: 'line_no', profile: 'P-L' }, Booking: { key: 'booking_no', profile: 'P-B' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', files: [], instances: [{ id: 'm1', partOf: null, file: 'i' }], sources: [
    S('orders', 'P-O', [['o', 'order_no']]),
    S('lines', 'P-L', [['l', 'line_no'], ['o', 'order_ref']], [{ type: 'PART_OF', fkColumn: 'o', targetIdProp: 'order_no' }]),
    S('bookings', 'P-B', [['b', 'booking_no'], ['l', 'line_ref'], ['m', 'machine_ref']],
      [{ type: 'FOR_LINE', fkColumn: 'l', targetIdProp: 'line_no' }, { type: 'ON', fkColumn: 'm', targetIdProp: 'element_id' }]),
  ] }],
};
const index = () => {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject) => i.add({ topic: 't', sourceId, eventType: 'created', id, value: { data }, receivedAt: 1 });
  add('orders', 'O1', { order_no: 'O1' });
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O1' }); add('lines', 'L2', { line_no: 'L2', order_ref: 'O9' }); add('lines', 'L3', { line_no: 'L3', order_ref: 'O8' });
  add('bookings', 'B1', { booking_no: 'B1', line_ref: 'L1', machine_ref: 'm1' }); add('bookings', 'B2', { booking_no: 'B2', line_ref: 'L7', machine_ref: 'm9' });
  return i;
};

test('no partial source: every key that finds nothing is broken (as before)', () => {
  const g = recordGaps({ model: M, site: 's', index: index(), programs: [] });
  assert.deepEqual(g.map((x) => x.kind), ['broken-keys']);
  assert.deepEqual(g[0]!.items, ['bookings FOR_LINE line_ref → line_no: 1 of 2 find nothing (L7)', 'bookings ON machine_ref → element_id: 1 of 2 find nothing (m9)',
    'lines PART_OF order_ref → order_no: 2 of 3 find nothing (O8, O9)']);
  assert.deepEqual(recordGaps({ model: M, site: 's', index: index(), programs: [], partial: {} }), g, 'an empty partial map changes nothing');
});

test('orders read in part: their keys are unchecked, not broken; machines (instances) and fully read sources stay broken', () => {
  const g = recordGaps({ model: M, site: 's', index: index(), programs: [], partial: { orders: { read: 1, total: 50 } } });
  assert.deepEqual(g, [
    { kind: 'broken-keys', severity: 'break', title: '2 relations whose key finds nothing', evidence: ['git unsac/3.0.0 sources + contract', 'broker records (6)'],
      items: ['bookings FOR_LINE line_ref → line_no: 1 of 2 find nothing (L7)', 'bookings ON machine_ref → element_id: 1 of 2 find nothing (m9)'] },
    { kind: 'unchecked-keys', severity: 'note', title: '1 relations point into records read only in part',
      evidence: ['git unsac/3.0.0 sources + contract', 'broker: only the newest records of a big kind were read'],
      items: ['lines PART_OF order_ref → order_no: 2 of 3 not among the records read (O8, O9) — orders read 1 of 50'] },
  ]);
  const both = recordGaps({ model: M, site: 's', index: index(), programs: [], partial: { orders: { read: 1, total: 50 }, lines: { read: 3, total: 9 } } });
  assert.deepEqual(both.map((x) => [x.kind, x.items]), [
    ['broken-keys', ['bookings ON machine_ref → element_id: 1 of 2 find nothing (m9)']],
    ['unchecked-keys', ['bookings FOR_LINE line_ref → line_no: 1 of 2 not among the records read (L7) — lines read 3 of 9',
      'lines PART_OF order_ref → order_no: 2 of 3 not among the records read (O8, O9) — orders read 1 of 50']],
  ]);
  assert.deepEqual(recordGaps({ model: M, site: 's', index: index(), programs: [], partial: { bookings: { read: 2, total: 99 } } })[0]!.items.length, 3,
    'a partial source that is no target changes nothing');
});
