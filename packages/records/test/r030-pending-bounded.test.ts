// 0.3.0 (QA code audit, record-index.ts:45): once the sorted view existed, every record the broker sent was held in the pending change
// sets until the next all(), byKey() or where() — and every superseded record stayed alive. A record updated 5×/s for an hour with no read
// kept ~18 000 old records. A record that joined and is replaced before the next read now only swaps its pending entry: the records
// kept for the next read are at most the ones in the view plus the ones that joined since, never every version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { createRecordIndex } from '../src/index.ts';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
const model = { sites: [{ name: 'w', sources: [{ sourceId: 's0', json: { profileRef: 'p' } }] }], contract: { json: { nodes: { Thing: { profile: 'p', key: 'k' } } } } } as never;
const put = (idx: ReturnType<typeof createRecordIndex>, id: string, at: number) =>
  idx.add({ topic: `t.s0.${id}`, sourceId: 's0', id, eventType: 'upsert', receivedAt: at, value: { data: { id, at, k: `K${at % 3}` } } } as never);

test('P1 many updates of a few records with no read between: the superseded versions are not kept, and the view stays right', async () => {
  const idx = createRecordIndex(model, 'w');
  for (let i = 0; i < 50; i++) put(idx, `r${i}`, i);
  idx.all(); idx.byKey('k', 'K0'); idx.where('s0', 'k', 'K1');
  const refs: WeakRef<object>[] = [];
  let at = 100;
  for (let n = 0; n < 20_000; n++) {
    const r = put(idx, `r${n % 5}`, ++at);
    if (n < 19_000) refs.push(new WeakRef(r as object));
  }
  await new Promise((res) => setImmediate(res));
  gc(); await new Promise((res) => setImmediate(res)); gc();
  const alive = refs.filter((w) => w.deref() !== undefined).length;
  assert.ok(alive <= 10, `${alive} of 19 000 superseded records still alive before the next read`);
  const all = idx.all();
  assert.equal(all.length, 50);
  assert.deepEqual(all.map((r) => r.id), [...Array(50).keys()].map((i) => `r${i}`).sort());
  for (let i = 0; i < 5; i++) assert.equal((all.find((r) => r.id === `r${i}`)!.data as { at: number }).at, 100 + 20_000 - 4 + i);
  const lastAt = (id: string) => (all.find((r) => r.id === id)!.data as { at: number }).at;
  assert.deepEqual(idx.byKey('k', 'K0').map((r) => r.id), all.filter((r) => lastAt(r.id) % 3 === 0).map((r) => r.id));
  assert.deepEqual(idx.where('s0', 'k', 'K1').map((r) => r.id), all.filter((r) => lastAt(r.id) % 3 === 1).map((r) => r.id));
});

test('P2 new records that are deleted again before the next read leave nothing pending, and the view stays right', () => {
  const idx = createRecordIndex(model, 'w');
  for (let i = 0; i < 10; i++) put(idx, `a${i}`, i);
  idx.all();
  for (let n = 0; n < 1000; n++) { put(idx, `x${n}`, 100 + n); idx.add({ topic: `t.s0.x${n}`, sourceId: 's0', id: `x${n}`, eventType: 'deleted', receivedAt: 2000 + n, value: null } as never); }
  put(idx, 'a3', 5000);
  assert.deepEqual(idx.all().map((r) => r.id), [...Array(10).keys()].map((i) => `a${i}`));
  assert.equal((idx.get('s0', 'a3')!.data as { at: number }).at, 5000);
});

// 0.3.0 (QA journey on rc1): warm() makes the byKey lists ahead in steps; records that come, change or go meanwhile are in them after
test('P3 warm() while records come, change and go: byKey answers as when made at once', async () => {
  const idx = createRecordIndex(model, 'w');
  for (let i = 0; i < 30_000; i++) put(idx, `r${i}`, i);
  idx.all();
  const w = idx.warm!();
  let at = 100_000;
  for (let n = 0; n < 40; n++) {
    await new Promise((ok) => setImmediate(ok));
    put(idx, `r${n * 7}`, ++at);
    put(idx, `new${n}`, ++at);
    idx.add({ topic: `t.s0.r${n * 11 + 1}`, sourceId: 's0', id: `r${n * 11 + 1}`, eventType: 'deleted', receivedAt: ++at, value: null } as never);
  }
  await w;
  const fresh = createRecordIndex(model, 'w');
  for (const r of idx.all()) put(fresh, r.id, (r.data as { at: number }).at);
  for (const k of ['K0', 'K1', 'K2']) assert.deepEqual(idx.byKey('k', k).map((r) => r.id), fresh.byKey('k', k).map((r) => r.id), k);
});
