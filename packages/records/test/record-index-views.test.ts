// UX-P8C oracle: the record index keeps its views (all, byKey, where) between calls — on the hub, gaps called linksOf per record,
// and all() sorted ~12 000 records every time: one gaps() call took 11 s and the app hung. Same answers as before, after every add.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Model, Source, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '../src/index.ts';
import type { BusinessRecord } from '../src/index.ts';

const S = (sourceId: string, profileRef: string): Source => ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, profileRef } });
const M: Model = {
  tag: { name: 'unsac/2.0.0', version: '2.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'standard/contract.json', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' }, Line: { key: 'line_no', profile: 'P-L' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', instances: [], sources: [S('orders', 'P-O'), S('lines', 'P-L'), S('loose', 'P-X')], files: [] }],
};
const cmp = (a: BusinessRecord, b: BusinessRecord) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);
const ids = (rs: BusinessRecord[]) => rs.map((r) => `${r.sourceId}/${r.id}`);

test('where: by source, field and value (a number as its String), by id; nothing for another source, field or value', () => {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject, at = 1) => i.add({ topic: 't', sourceId, eventType: 'created', id, value: { data }, receivedAt: at });
  add('orders', 'O2', { order_no: 'O2' }); add('orders', 'O1', { order_no: 'O1' });
  add('lines', 'L3', { line_no: 'L3', order_ref: 'O1', qty: 5 }); add('lines', 'L1', { line_no: 'L1', order_ref: 'O1', qty: '5' });
  add('lines', 'L2', { line_no: 'L2', order_ref: 'O2' }); add('loose', 'X1', { order_ref: 'O1' });
  add('lines', 'L4', { line_no: 'L4', order_ref: { no: 'O1' } }); add('lines', 'L5', { line_no: 'L5', order_ref: null });
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O1')), ['lines/L1', 'lines/L3']);
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O2')), ['lines/L2']);
  assert.deepEqual(ids(i.where('loose', 'order_ref', 'O1')), ['loose/X1']);
  assert.deepEqual(ids(i.where('lines', 'qty', '5')), ['lines/L1', 'lines/L3'], 'a number counts as its String');
  assert.deepEqual(i.where('lines', 'order_ref', 'O9'), []);
  assert.deepEqual(i.where('lines', 'nofield', 'O1'), []);
  assert.deepEqual(i.where('nosource', 'order_ref', 'O1'), []);
  assert.deepEqual(i.where('lines', 'order_ref', '[object Object]'), [], 'an object is no value');
});

test('every view follows each add, update and delete; returned arrays are the caller\'s', () => {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject, at: number, eventType = 'created') => i.add({ topic: 't', sourceId, eventType, id, value: { data }, receivedAt: at });
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O1' }, 1);
  add('orders', 'O1', { order_no: 'O1' }, 1);
  assert.deepEqual(ids(i.all()), ['lines/L1', 'orders/O1']);
  assert.deepEqual(ids(i.byKey('order_no', 'O1')), ['orders/O1']);
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O1')), ['lines/L1']);
  // the views were built; now change the data
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O2' }, 2, 'updated');
  add('lines', 'L0', { line_no: 'L0', order_ref: 'O1' }, 2);
  add('orders', 'O0', { order_no: 'O1' }, 2);
  assert.deepEqual(ids(i.all()), ['lines/L0', 'lines/L1', 'orders/O0', 'orders/O1'], 'all after adds');
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O1')), ['lines/L0'], 'L1 moved to O2');
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O2')), ['lines/L1']);
  assert.deepEqual(ids(i.byKey('order_no', 'O1')), ['orders/O0', 'orders/O1'], 'byKey after an add, by id');
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O1' }, 1, 'updated');
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O2')), ['lines/L1'], 'an older message does not win');
  i.add({ topic: 't', sourceId: 'lines', eventType: 'deleted', id: 'L0', value: {}, receivedAt: 3 });
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O1')), [], 'deleted');
  assert.deepEqual(ids(i.all()), ['lines/L1', 'orders/O0', 'orders/O1']);
  const a = i.all(); a.pop(); a.reverse();
  const b = i.byKey('order_no', 'O1'); b.length = 0;
  const w = i.where('lines', 'order_ref', 'O2'); w.push(a[0]!);
  assert.deepEqual(ids(i.all()), ['lines/L1', 'orders/O0', 'orders/O1'], 'changing a returned array never changes the index');
  assert.deepEqual(ids(i.byKey('order_no', 'O1')), ['orders/O0', 'orders/O1']);
  assert.deepEqual(ids(i.where('lines', 'order_ref', 'O2')), ['lines/L1']);
});

test('hub size: 12 000 records, then all, byKey and where once per record — the same answers as a full scan, in under 3 s', () => {
  const i = createRecordIndex(M, 's');
  for (let n = 0; n < 2000; n++) i.add({ topic: 't', sourceId: 'orders', eventType: 'created', id: `O${n}`, value: { data: { order_no: `O${n % 1500}` } }, receivedAt: n });
  for (let n = 0; n < 10000; n++) i.add({ topic: 't', sourceId: 'lines', eventType: 'created', id: `L${n}`, value: { data: { line_no: `L${n}`, order_ref: `O${n % 2100}` } }, receivedAt: n });
  const every = i.all();
  assert.equal(every.length, 12000);
  assert.deepEqual(ids(every), ids([...every].sort(cmp)));
  const t = Date.now();
  let found = 0;
  for (const r of every) {
    found += i.all().length > 0 ? 1 : 0;
    found += i.byKey('order_no', r.keyValue).length;
    found += i.where('lines', 'order_ref', r.keyValue).length;
  }
  const ms = Date.now() - t;
  // the answers, by full scans of one snapshot
  for (const v of ['O0', 'O7', 'O1499', 'O1500', 'O2099', 'L5']) {
    assert.deepEqual(ids(i.byKey('order_no', v)), ids(every.filter((r) => r.key === 'order_no' && r.keyValue === v)), v);
    assert.deepEqual(ids(i.where('lines', 'order_ref', v)), ids(every.filter((r) => r.sourceId === 'lines' && text(r.data['order_ref']) === v)), v);
  }
  assert.ok(found > 12000);
  assert.ok(ms < 3000, `36 000 calls took ${ms} ms`);
});
