// 0.2.24 (QA rc5 nightly 26.11.2026, morning report: "Collecting what each system holds" stalled the app up to 9.5 s after 257,856
// confirmations were read): systemExports merges the period's records into the session's in steps and lets the event loop through —
// the longest stall stays under 300 ms with 258 k period records and 60 k session records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemExports } from '../src/main/compare.ts';
import { createPeriodStore } from '../src/main/period-store.ts';
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';

const model = { convention: { json: { worlds: { it: { categories: ['erp'] } } } }, profiles: [{ profileId: 'p', json: { category: 'erp' } }],
  sites: [{ name: 'werk1', sources: ['erp-bde', 'erp-orders', 'erp-stock'].map((s) => ({ sourceId: s, json: { profileRef: 'p' } })) }] };
const rec = (i: number) => ({ confirmation_no: `BDE-${i}`, order_no: `ORD-${i % 900}`, machine_no: `sgm-0${i % 9}`, good_qty: i % 50, started_at: new Date(1764000000000 + i * 1000).toISOString() });

test('C1 the collect step never stalls the app: 258 k period records, longest stall < 300 ms', async () => {
  const live = Array.from({ length: 60000 }, (_, i) => ({ sourceId: i % 2 ? 'erp-orders' : 'erp-bde', id: i % 2 ? `L${i}` : `BDE-${i}`, label: 'X', data: rec(i), receivedAt: i }));
  const session = { records: () => ({ all: () => live }), topics: () => [] } as never;
  const period = createPeriodStore();
  for (let i = 0; i < 258000; i++) period.put({ sourceId: 'erp-bde', id: `BDE-${i}`, receivedAt: 1e6 + i, data: rec(i) });
  let max = 0, last = Date.now();
  let files: Awaited<ReturnType<typeof systemExports>> = [];
  const t = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
  try {
    files = await systemExports(session, model as never, 'werk1', undefined, period.values());
    // the period's version wins over the session's for the same record, every record once
    assert.equal(files.find((f) => f.name === 'erp-bde.csv')?.rows, 258000);
    assert.equal(files.find((f) => f.name === 'erp-orders.csv')?.rows, 30000);
  } finally { clearInterval(t); period.close(); for (const f of files) if (f.path !== undefined) rmSync(dirname(f.path), { recursive: true, force: true }); }
  assert.ok(max < 300, `longest stall ${max} ms`);
});
