// Compare sorts each system's records by id before it writes the system's export. The plant's records arrive in no order of their ids (a
// broker gives them as they were sent), and sorting a source of a quarter of a million of them in one piece froze the window: close to a
// second on a slow computer. Records that are already in order sort almost for free, so a test with counted-up ids does not see it.
//   S1 the whole system exports: no stall as long as half of that one sort
//   S2 the exports a user pulls (the other Compare lane): the same
//   S3 the rows still stand in the order of their ids
// The limit is measured on the computer the test runs on (the sort in one piece), so it means the same on a fast and on a slow one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream, rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname } from 'node:path';
import { systemExports, type ExportFile } from '../src/main/compare.ts';
import { userExportsAsync } from '../src/main/export-lane.ts';

const RECORDS = 260_000;
const ROUNDS = 3;
const START = Date.parse('2026-12-01T00:00:00Z');
const SOURCE = 'mes-confirmations';
// a step without a common divisor with RECORDS visits every number once, in no order
const idOf = (i: number): string => `C-${String((i * 100_003) % RECORDS).padStart(7, '0')}`;
const records = Array.from({ length: RECORDS }, (_, i) => ({ sourceId: SOURCE, id: idOf(i), label: 'X', receivedAt: START + i, data: { confirmation_no: idOf(i), good_qty: i % 40, actual_end_time: new Date(START + i * 100).toISOString() } }));
const model = { convention: { json: { worlds: { it: { categories: ['mes'] } } } }, profiles: [{ profileId: 'p', json: { category: 'mes' } }],
  sites: [{ name: 'plant', sources: [{ sourceId: SOURCE, json: { profileRef: 'p' } }] }] };
const session = { records: () => ({ all: () => records }), topics: () => [] } as never;

const drop = (files: readonly ExportFile[]): void => { for (const f of files) if (f.path !== undefined) rmSync(dirname(f.path), { recursive: true, force: true }); };
const collect = (): Promise<ExportFile[]> => systemExports(session, model as never, 'plant');
const pull = async (): Promise<ExportFile[]> => (await userExportsAsync([SOURCE], ['C-0000007'], START + 30 * 86_400_000, records, { from: START, to: START + 86_400_000 })).files;

/** the shortest time the sort takes in one piece */
function sortInOnePiece(): number {
  let least = Infinity;
  for (let i = 0; i < ROUNDS; i++) {
    const copy = [...records], t0 = performance.now();
    copy.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    least = Math.min(least, performance.now() - t0);
  }
  return least;
}
/** the longest stall of the best round: a stall the code makes is there every time, a pause of the computer or the garbage collector is not */
async function longestStall(run: () => Promise<ExportFile[]>): Promise<number> {
  let least = Infinity;
  for (let i = 0; i < ROUNDS; i++) {
    let max = 0, last = performance.now();
    const tick = setInterval(() => { const now = performance.now(); max = Math.max(max, now - last - 10); last = now; }, 10);
    try { drop(await run()); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
    least = Math.min(least, max);
  }
  return least;
}
async function idsOf(f: ExportFile): Promise<string[]> {
  const lines = f.text.split('\r\n').filter((l) => l !== '');
  if (f.path !== undefined) for await (const l of createInterface({ input: createReadStream(f.path, 'utf8'), crlfDelay: Infinity })) lines.push(l);
  const at = lines[0]!.split(',').indexOf('confirmation_no');
  return lines.slice(1).map((l) => l.split(',')[at]!);
}

for (const [name, run] of [['S1 the whole system exports', collect], ['S2 the exports a user pulls', pull]] as const) {
  test(`${name}: ${RECORDS} records in no order of their ids never hold the app as long as half their sort in one piece`, { timeout: 300_000 }, async (t) => {
    const whole = sortInOnePiece(), stall = await longestStall(run);
    const message = `longest stall ${Math.round(stall)} ms, the sort in one piece ${Math.round(whole)} ms`;
    t.diagnostic(message);
    assert.ok(stall < whole / 2, message);
  });
}

test('S3 the rows of both exports stand in the order of their ids, every record once', { timeout: 300_000 }, async () => {
  const expected = records.map((r) => r.id).sort();
  for (const run of [collect, pull]) {
    const files = await run();
    try {
      const ids = await idsOf(files.find((f) => f.name === `${SOURCE}.csv`)!);
      assert.equal(ids.length, RECORDS);
      assert.equal(ids.findIndex((id, i) => id !== expected[i]), -1, 'the first row out of order');
    } finally { drop(files); }
  }
});
