// The test of the morning report's longest stall (r0311-period-no-stall) was red in some runs and green in others, with the same code. Its
// long stalls were garbage collections while the exports were written: every record of the period cost several promises each time it was read
// back from disk (the test runner's async hook tracks each promise until it is collected), and a new object with a function of its own each
// time the period was gone through. With ~232 k records, how much of that fell into one collection decided the result. So the promises and
// the objects are looked at here, not the time: they are the same on every computer and under any load.
//   P1 the exports of a period on disk make far fewer promises than the period has records, and every row is still right
//   P2 going through the period again gives the same record objects, not new ones
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHook } from 'node:async_hooks';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { systemExports } from '../src/main/compare.ts';
import { createPeriodStore } from '../src/main/period-store.ts';

const RECORDS = 40_000;
const SOURCE = 'confirmations';
const model = { convention: { json: { worlds: { it: { categories: ['erp'] } } } }, profiles: [{ profileId: 'p', json: { category: 'erp' } }],
  sites: [{ name: 'plant', sources: [{ sourceId: SOURCE, json: { profileRef: 'p' } }] }] };
const idOf = (i: number): string => `C-${String(i).padStart(6, '0')}`;
const data = (i: number) => ({ confirmation_no: idOf(i), good_qty: i % 50 });

/** the promises made while `run` ran */
async function promisesOf(run: () => Promise<void>): Promise<number> {
  let made = 0;
  const hook = createHook({ init(_id, type) { if (type === 'PROMISE') made++; } }).enable();
  try { await run(); } finally { hook.disable(); }
  return made;
}

test(`P1 the exports of ${RECORDS} period records on disk make fewer promises than a tenth of the records`, { timeout: 120_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa685-'));
  const period = createPeriodStore(dir);
  let files: Awaited<ReturnType<typeof systemExports>> = [];
  try {
    let bytes = 0;
    for (let i = 0; i < RECORDS; i++) { period.put({ sourceId: SOURCE, id: idOf(i), receivedAt: 1000 + i, data: data(i) }); bytes += Buffer.byteLength(JSON.stringify(data(i))) + 1; }
    const file = join(dir, readdirSync(dir)[0]!, 'records.ndjson');
    while (statSync(file).size < bytes) await new Promise((ok) => setTimeout(ok, 5));   // the test's timeout ends a write that never comes
    // the session knows every second record in an older version: the period's version replaces it and is read from disk like the others
    const older = Array.from({ length: RECORDS / 2 }, (_, i) => ({ sourceId: SOURCE, id: idOf(2 * i), label: 'X', data: { confirmation_no: 'old' }, receivedAt: 1 }));
    const session = { records: () => ({ all: () => older }), topics: () => [] } as never;
    const made = await promisesOf(async () => { files = await systemExports(session, model as never, 'plant', undefined, period.values()); });
    const lines = readFileSync(files.find((f) => f.name === `${SOURCE}.csv`)!.path!, 'utf8').trimEnd().split('\r\n');
    assert.equal(lines.length, RECORDS + 1);
    assert.equal(lines[0], 'confirmation_no,good_qty');
    for (let i = 0; i < RECORDS; i++) assert.equal(lines[i + 1], `${idOf(i)},${i % 50}`);
    t.diagnostic(`${made} promises for ${RECORDS} records`);
    assert.ok(made < RECORDS / 10, `${made} promises for ${RECORDS} records`);
  } finally {
    period.close();
    for (const f of files) if (f.path !== undefined) rmSync(dirname(f.path), { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

test('P2 going through the period again makes no new object per record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa685-'));
  const period = createPeriodStore(dir);
  try {
    for (let i = 0; i < 100; i++) period.put({ sourceId: SOURCE, id: idOf(i), receivedAt: i, data: data(i) });
    const first = [...period.values()], again = [...period.values()];
    assert.equal(first.length, 100);
    assert.ok(first.every((r, i) => r === again[i]), 'the same record objects');
  } finally { period.close(); rmSync(dir, { recursive: true, force: true }); }
});
