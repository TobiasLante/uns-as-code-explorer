// UX-P18A oracle: a field reference (…_ref) for which the contract has no key, and whose value is a plant instance (its id or code),
// resolves to that instance — machine_ref = "sgm-006" on a booking is the machine sgm-006. Hand-made model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';

const M: Model = {
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' }, Booking: { key: 'booking_no', profile: 'P-B' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', files: [], instances: [{ id: 'sgm-006', partOf: null, file: 'i', code: 'SGM6' }, { id: 'cnc-001', partOf: null, file: 'i' }],
    sources: [{ path: 'sites/s/sources/bookings.json', sourceId: 'bookings', json: { sourceId: 'bookings', profileRef: 'P-B' } },
      { path: 'sites/s/sources/orders.json', sourceId: 'orders', json: { sourceId: 'orders', profileRef: 'P-O' } }] }],
};

test('a …_ref without a contract key: its value is an instance id or code → that instance, found; else no key, not found', () => {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject) => i.add({ topic: 't', sourceId, eventType: 'created', id, value: { data }, receivedAt: 1 })!;
  add('orders', 'O1', { order_no: 'O1' });
  const b = add('bookings', 'B1', { booking_no: 'B1', machine_ref: 'sgm-006', tool_ref: 'SGM6', line_ref: 'sgm-99', other_ref: '', order_ref: 'O1', unit_ref: 'cnc-001' });
  const f = linksOf(b, i, M, 's').filter((l) => l.relation === 'field');
  assert.deepEqual(f.map((l) => [l.field, l.targetIdProp, l.instances.map((x) => x.id).join(), l.records.length, l.found]), [
    ['machine_ref', 'element_id', 'sgm-006', 0, true],
    ['tool_ref', 'element_id', 'sgm-006', 0, true],
    ['line_ref', '', '', 0, false],
    ['other_ref', '', '', 0, false],
    ['order_ref', 'order_no', '', 1, true],
    ['unit_ref', 'element_id', 'cnc-001', 0, true],
  ]);
  // 0.2.13 UX-F1 (owner 11.11.2026: a match by value is shown, marked): a field whose name suggests a key is looked up by that key
  // first; when no record has it, the value may still be an instance id — found, basis "value" (it was "not found" before 0.2.13)
  add('orders', 'cnc-001', { order_no: 'cnc-001' });
  const b2 = add('bookings', 'B2', { booking_no: 'B2', order_ref: 'sgm-006' });
  assert.deepEqual(linksOf(b2, i, M, 's').filter((l) => l.field === 'order_ref').map((l) => [l.basis, l.targetIdProp, l.instances.length, l.found]), [['value', 'element_id', 1, true]]);
  const b3 = add('bookings', 'B3', { booking_no: 'B3', order_ref: 'cnc-001' });
  assert.deepEqual(linksOf(b3, i, M, 's').filter((l) => l.field === 'order_ref').map((l) => [l.basis, l.targetIdProp, l.records.length, l.instances.length]), [['value', 'order_no', 1, 0]], 'the named key wins over an instance of the same name');
});
