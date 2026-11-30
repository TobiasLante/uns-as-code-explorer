// 0.3.0 (QA journey on rc2: the answer check after Compare stalled the app 1.3 s — follow by a key alone scanned every record per ID of
// an answer): withKey(value) answers from the byKey lists and the records by id, the same records a scan for keyValue or id gives, by
// sourceId then id — also after records change, are deleted, or come from a source without a key in the contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecordIndex } from '../src/index.ts';

const model = { sites: [{ name: 'w', sources: [{ sourceId: 'a', json: { profileRef: 'pa' } }, { sourceId: 'b', json: { profileRef: 'pb' } }, { sourceId: 'c', json: { profileRef: 'none' } }] }],
  contract: { json: { nodes: { A: { profile: 'pa', key: 'no' }, B: { profile: 'pb', key: 'ref' } } } } } as never;
const put = (idx: ReturnType<typeof createRecordIndex>, sourceId: string, id: string, data: Record<string, unknown>, at = 1, eventType = 'upsert') =>
  idx.add({ topic: `t.${sourceId}.${id}`, sourceId, id, eventType, receivedAt: at, value: { data } } as never);

test('K1 withKey gives what a scan for keyValue or id gives, through changes and deletes', async () => {
  const idx = createRecordIndex(model, 'w');
  const scan = (v: string) => idx.all().filter((r) => r.keyValue === v || r.id === v).map((r) => `${r.sourceId}/${r.id}`);
  const got = (v: string) => idx.withKey!(v).map((r) => `${r.sourceId}/${r.id}`);
  for (let i = 0; i < 300; i++) { put(idx, 'a', `a${i}`, { no: `K-${i % 50}` }); put(idx, 'b', `K-${i % 70}x${i}`, { ref: `K-${i}` }); put(idx, 'c', `K-${i}`, { v: i }); }
  await idx.warm!();
  const values = ['K-1', 'K-49', 'K-120', 'a7', 'K-3x3', 'nothing'];
  for (const v of values) assert.deepEqual(got(v), scan(v), v);
  put(idx, 'a', 'a1', { no: 'K-120' }, 2); put(idx, 'c', 'K-49', {}, 3, 'deleted'); put(idx, 'b', 'new', { ref: 'K-1' }, 4);
  for (const v of values) assert.deepEqual(got(v), scan(v), `${v} after changes`);
  assert.ok(got('K-120').length >= 3);
});
