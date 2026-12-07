// 0.3.1 (QA review v0.3.0, #310): the two answers gave 1,306 and 1,308 for the same single WMS record — the plant lane's files were taken
// at the start of the preparation, the export lane's minutes later from the live session; the record changed in between. Both lanes are
// built from ONE snapshot of the session's records, and period records newer than that moment are left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { systemExports } from '../src/main/compare.ts';
import { asOfPeriod } from '../src/main/export-lane.ts';

const model = { convention: { json: { worlds: { it: { categories: ['wms'] } } } }, profiles: [{ profileId: 'p', json: { category: 'wms' } }],
  sites: [{ name: 'werk1', sources: [{ sourceId: 'wms-quants', json: { profileRef: 'p' } }] }] };
const old = { sourceId: 'wms-quants', id: 'Q-1', label: 'X', data: { lot: 'BATCH-1', qty: 1306 }, receivedAt: 100 };
const newer = { ...old, data: { lot: 'BATCH-1', qty: 1308 }, receivedAt: 200 };

test('systemExports reads the snapshot it is given, not the live session', async () => {
  const session = { records: () => ({ all: () => [newer] }), topics: () => [] } as never;
  const files = await systemExports(session, model as never, 'werk1', undefined, undefined, [old] as never);
  const f = files.find((x) => x.name === 'wms-quants.csv');
  const text = f?.text ?? (f?.path !== undefined ? readFileSync(f.path, 'utf8') : '');
  try { assert.match(text, /1306/); assert.doesNotMatch(text, /1308/); } finally { for (const x of files) if (x.path !== undefined) rmSync(dirname(x.path), { recursive: true, force: true }); }
});
test('asOfPeriod leaves out period records newer than the snapshot', () => {
  assert.deepEqual([...asOfPeriod([old, newer], 150)].map((r) => r.receivedAt), [100]);
  assert.deepEqual([...asOfPeriod([old, newer], 200)].map((r) => r.receivedAt), [100, 200]);
});
