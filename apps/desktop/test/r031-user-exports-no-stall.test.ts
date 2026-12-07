// K1 night 2 (QA journey of b250815, 02.12.2026: the 8D question's preparation stalled the app; own profile of the same step on the build
// host under the pod's CPU quota: 438 ms and 347 ms in export-lane.ts userExportSteps). An 8D order brings hundreds of keys (its lots,
// job orders, inspection lots); every record of every system was searched for all of them, 2,000 records between two breaths, and the
// machines/times loop at the end searched each record again for every machine field and never breathed at all.
// U1: the user exports of an order with 800 keys over 60,000 records of 9 systems: the app's longest stall stays under 100 ms (the QA pod
//     is ~3x slower; its limit is 1,000 ms). The same exports in one go take far longer — the test measures the work, not an empty call.
// U2: the stepped exports are exactly the exports in one go (files, recipe, machines, window).
// Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userExports, userExportsAsync, type SysRecord } from '../src/main/export-lane.ts';

const iso = (i: number) => new Date(Date.parse('2026-12-01T00:00:00Z') + i * 1000).toISOString();
const ORDER = 'CO-BIG-7';
const keys = [ORDER, ...Array.from({ length: 799 }, (_, i) => `CH-BIG-${i}`)];
const systems = ['erp-bde-confirmations', 'erp-material-lots', 'erp-job-orders', 'erp-production-orders', 'sim-v5-qms-inspections', 'mes-stops', 'mes-downtimes', 'wms-moves', 'lims-samples'];
function* pool(): Generator<SysRecord> {
  for (let i = 0; i < 60_000; i++) {
    const src = systems[i % systems.length]!;
    const lot = i % 3 === 0 ? `CH-BIG-${i % 800}` : `CH-OTHER-${i}`;
    yield { sourceId: src, id: `${src}-${i}`, data: { record_no: `${src}-${i}`, material_lot_ref: lot, order_ref: i % 5 === 0 ? ORDER : `CO-X-${i % 97}`, machine_ref: `sgm-0${1 + (i % 6)}`, good_qty: i % 40, comment: `note ${i} for shift ${i % 3}`, actual_end_time: iso(i) } };
  }
}
const now = Date.parse('2026-12-02T12:00:00Z');
const window = { from: Date.parse('2026-12-01T06:00:00Z'), to: Date.parse('2026-12-01T10:00:00Z') };

async function longestStall(fn: () => Promise<unknown>): Promise<number> {
  let max = 0, last = Date.now();
  const tick = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
  try { await fn(); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
  return max;
}

test('U1 the user exports of an order with 800 keys over 60,000 records: the app\'s longest stall stays under 100 ms', { timeout: 300_000 }, async (t) => {
  const recs = [...pool()];
  const t0 = performance.now();
  const one = userExports(systems, keys, now, recs, window);
  const inOneGo = Math.round(performance.now() - t0);
  const stall = await longestStall(() => userExportsAsync(systems, keys, now, recs, window));
  t.diagnostic(`user exports: in one go ${inOneGo} ms, stepped: longest stall ${stall} ms; ${one.files.length} files, ${one.machines.length} machines`);
  assert.ok(inOneGo > 300, `the exports in one go took only ${inOneGo} ms — the test no longer measures the work`);
  assert.ok(stall < 100, `userExportsAsync held the app ${stall} ms (in one go: ${inOneGo} ms)`);
});

test('U2 the stepped user exports are exactly the exports in one go', { timeout: 300_000 }, async () => {
  const recs = [...pool()].slice(0, 12_000);
  for (const w of [window, undefined]) assert.deepEqual(await userExportsAsync(systems, keys, now, recs, w), userExports(systems, keys, now, recs, w));
});
