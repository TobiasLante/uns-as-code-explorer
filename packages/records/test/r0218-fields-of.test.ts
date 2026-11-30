// R0218-MAPPINGS-FAST oracle (17.11.2026, owner: "mach die mappings auch schneller"). The Model tab asks mappings() every second; it
// walked every record (~30,000 on the demo broker) for the attribute names they carry: ~110 ms each second, up to 190 ms. The index now
// keeps those names per source while records come and go — the same answer as walking all(), without walking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import type { Model, Source, JsonObject } from '@uns-explorer/model-git';
import { createRecordIndex } from '../src/index.ts';
import type { RecordIndex } from '../src/index.ts';

const S = (sourceId: string, profileRef: string): Source => ({ path: `sites/s/sources/${sourceId}.json`, sourceId, json: { sourceId, profileRef } });
const M: Model = {
  tag: { name: 'unsac/2.0.0', version: '2.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'standard/contract.json', json: { nodes: { Order: { key: 'order_no', profile: 'P-O' }, Line: { key: 'line_no', profile: 'P-L' } } } },
  profiles: [], payloads: [], problems: [],
  sites: [{ name: 's', instances: [], sources: [S('orders', 'P-O'), S('lines', 'P-L'), S('loose', 'P-X')], files: [] }],
};
// the reference: the names the records of a source carry now, walked from all()
const walked = (i: RecordIndex, sourceId: string) => [...new Set(i.all().filter((r) => r.sourceId === sourceId).flatMap((r) => Object.keys(r.data)))].sort();

test('R0218: fieldsOf — the attribute names the records of a source carry now, after every add, update and delete', () => {
  const i = createRecordIndex(M, 's');
  const add = (sourceId: string, id: string, data: JsonObject, at: number, eventType = 'created') => i.add({ topic: 't', sourceId, eventType, id, value: { data }, receivedAt: at });
  const same = (why: string) => { for (const s of ['orders', 'lines', 'loose', 'none']) assert.deepEqual(i.fieldsOf(s), walked(i, s), `${why}: ${s}`); };
  same('empty');
  add('lines', 'L1', { line_no: 'L1', order_ref: 'O1' }, 1); add('lines', 'L2', { line_no: 'L2', qty: 3 }, 1); add('orders', 'O1', { order_no: 'O1', note: null }, 1);
  same('added');
  assert.deepEqual(i.fieldsOf('lines'), ['line_no', 'order_ref', 'qty']);
  add('lines', 'L1', { line_no: 'L1' }, 2, 'updated');
  same('L1 lost order_ref');
  add('lines', 'L2', { line_no: 'L2', qty: 4, extra: 'x' }, 0, 'updated');
  same('an older state is ignored');
  add('lines', 'L2', { line_no: 'L2' }, 0, 'deleted');
  same('deleted');
  assert.deepEqual(i.fieldsOf('lines'), ['line_no']);
  add('loose', 'X', { a: 1 }, 1); add('loose', 'X', { a: 1 }, 2, 'deleted'); add('loose', 'X', { a: 1 }, 3, 'deleted');
  same('deleted twice');
  const got = i.fieldsOf('orders'); got.push('changed');
  assert.deepEqual(i.fieldsOf('orders'), ['note', 'order_no'], 'the returned array is the caller\'s');
});

test('R0218: on 30,000 records, 300 rounds of one new record + fieldsOf for every source in under 300 ms (no walk of all records)', () => {
  const i = createRecordIndex(M, 's');
  for (let n = 0; n < 30000; n++) i.add({ topic: 't', sourceId: n % 3 === 0 ? 'orders' : 'lines', eventType: 'created', id: `R${n}`, value: { data: { line_no: `R${n}`, [`f${n % 40}`]: n } }, receivedAt: 1 });
  const t0 = performance.now();
  for (let n = 0; n < 300; n++) {
    i.add({ topic: 't', sourceId: 'lines', eventType: 'updated', id: `R${n}`, value: { data: { line_no: `R${n}`, live: n } }, receivedAt: 2 });
    for (const s of ['orders', 'lines', 'loose']) i.fieldsOf(s);
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 300, `took ${Math.round(ms)} ms`);
  assert.deepEqual(i.fieldsOf('lines'), walked(i, 'lines'));
});
