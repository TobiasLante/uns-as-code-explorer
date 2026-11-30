// 0.7.2-j J5 oracle (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// A …_ref whose value is exactly an element id of the site (the instance codes along partOf, joined by ".") resolves to that instance —
// the same as its id or code (links-instances.test.ts UX-P18A). From the model, nothing hardcoded: another tree resolves its own element id.
//   L1 machine_ref = "factory.w1.line-a.m-1" → instance m1 (targetIdProp element_id, found)
//   L2 a dotted value that is no element id of the tree (a wrong level, a missing code) → not an instance
//   L3 another tree (codes acme / plant-7 / cell-9) → "acme.plant-7.cell-9.m-1" resolves, the werk1-shaped form does not
//   L4 TWIN id and code still resolve
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '@uns-explorer/records';
import { linksOf } from '../src/index.ts';

const modelOf = (codes: [string, string, string, string]): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: { Booking: { key: 'booking_no', profile: 'P-B' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', files: [],
    instances: [
      { id: 'ent', partOf: null, file: 'i', code: codes[0] },
      { id: 'w1', partOf: 'ent', file: 'i', code: codes[1] },
      { id: 'la', partOf: 'w1', file: 'i', code: codes[2] },
      { id: 'm1', partOf: 'la', file: 'i', code: codes[3] },
    ],
    sources: [{ path: 'sites/s/sources/bookings.json', sourceId: 'bookings', json: { sourceId: 'bookings', profileRef: 'P-B' } }] }],
});
const refOf = (M: Model, value: string) => {
  const i = createRecordIndex(M, 's');
  const b = i.add({ topic: 't', sourceId: 'bookings', eventType: 'created', id: 'B1', value: { data: { booking_no: 'B1', machine_ref: value } as JsonObject }, receivedAt: 1 })!;
  const l = linksOf(b, i, M, 's').find((x) => x.field === 'machine_ref')!;
  return [l.targetIdProp, l.instances.map((x) => x.id).join(), l.found];
};

test('L1 an element id resolves to its instance', () => {
  assert.deepEqual(refOf(modelOf(['factory', 'w1', 'line-a', 'm-1']), 'factory.w1.line-a.m-1'), ['element_id', 'm1', true]);
});
test('L2 a dotted value that is no element id is not an instance', () => {
  const M = modelOf(['factory', 'w1', 'line-a', 'm-1']);
  assert.deepEqual(refOf(M, 'factory.w1.m-1'), ['', '', false]);
  assert.deepEqual(refOf(M, 'w1.line-a.m-1'), ['', '', false]);
});
test('L3 another tree resolves its own element id only', () => {
  const M = modelOf(['acme', 'plant-7', 'cell-9', 'm-1']);
  assert.deepEqual(refOf(M, 'acme.plant-7.cell-9.m-1'), ['element_id', 'm1', true]);
  assert.deepEqual(refOf(M, 'factory.w1.line-a.m-1'), ['', '', false]);
});
test('L4 TWIN id and code still resolve', () => {
  const M = modelOf(['factory', 'w1', 'line-a', 'm-1']);
  assert.deepEqual(refOf(M, 'm1'), ['element_id', 'm1', true]);
  assert.deepEqual(refOf(M, 'm-1'), ['element_id', 'm1', true]);
});
