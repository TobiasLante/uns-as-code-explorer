// 0.3.0 (QA compare runs 27.11.2026: the main process stalled 1–5 s again and again while Compare answered): the sorted view of the records
// is kept while the broker sends — what changed (new, replaced, deleted records) is put in its place on the next read. all(), byKey() and
// where() must give exactly what they gave when made anew from all records, after a few changes and after many.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecordIndex } from '../src/index.ts';
import type { BusinessRecord } from '../src/index.ts';

const model = { sites: [{ name: 'w', sources: ['s0', 's1', 's2', 's3'].map((sourceId) => ({ sourceId, json: { profileRef: 'p' } })) }], contract: { json: { nodes: { Thing: { profile: 'p', key: 'k' } } } } } as never;
const put = (idx: ReturnType<typeof createRecordIndex>, sourceId: string, id: string, at: number, deleted = false) =>
  idx.add({ topic: `t.${sourceId}.${id}`, sourceId, id, eventType: deleted ? 'deleted' : 'upsert', receivedAt: at, value: { data: { id, at, m: `m${at % 3}`, k: `K${at % 7}` } } } as never);
const expected = (live: Map<string, { sourceId: string; id: string; at: number }>) =>
  [...live.values()].sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((r) => `${r.sourceId}/${r.id}@${r.at}`);
const seen = (rs: BusinessRecord[]) => rs.map((r) => `${r.sourceId}/${r.id}@${(r.data as { at: number }).at}`);

test('S1 the sorted view after new, replaced and deleted records equals a fresh sort — a few changes and many between reads', () => {
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const idx = createRecordIndex(model, 'w');
  const live = new Map<string, { sourceId: string; id: string; at: number }>();
  let at = 0;
  for (const batch of [3000, 1, 5, 200, 300, 2000, 0, 17]) {
    for (let k = 0; k < batch; k++) {
      const sourceId = `s${rnd(4)}`, id = `r${rnd(2500)}`, key = `${sourceId}/${id}`;
      if (rnd(10) === 0) { put(idx, sourceId, id, ++at, true); live.delete(key); }
      else { put(idx, sourceId, id, ++at); live.set(key, { sourceId, id, at }); }
    }
    assert.deepEqual(seen(idx.all()), expected(live), `after a batch of ${batch}`);
    const any = [...live.values()][0];
    if (any !== undefined) {
      assert.deepEqual(seen(idx.where(any.sourceId, 'm', `m${any.at % 3}`)), expected(new Map([...live].filter(([, r]) => r.sourceId === any.sourceId && r.at % 3 === any.at % 3))));
      assert.deepEqual(seen(idx.byKey('k', `K${any.at % 7}`)), expected(new Map([...live].filter(([, r]) => r.at % 7 === any.at % 7))));
    }
  }
  // an older version never replaces a newer one
  const one = [...live.values()][0]!;
  put(idx, one.sourceId, one.id, 0);
  assert.deepEqual(seen(idx.all()), expected(live));
});

test('S2 a read right after one new record costs no new sort: 200 k records, the middle read under 50 ms', () => {
  const idx = createRecordIndex(model, 'w');
  for (let i = 0; i < 200_000; i++) put(idx, `s${i % 20}`, `r${(i * 7919) % 200_000}`, i);
  idx.all();
  const took: number[] = [];
  for (let k = 0; k < 21; k++) {
    put(idx, `s${k % 20}`, `new-${k}`, 1e6 + k);
    const t = performance.now(); idx.all(); took.push(performance.now() - t);
  }
  // the middle of 21 reads: a pause of the garbage collector in one of them (other test files run beside this one) is not the index
  const mid = [...took].sort((a, b) => a - b)[10]!;
  assert.ok(mid < 50, `a read after one new record took ${Math.round(mid)} ms (all: ${took.map(Math.round).join(', ')})`);
});
