// #651 (tag run v0.3.8): the window stood still for 1.8 s, 54 ms of it computing — the period's records were written to disk inside the call that
// received them, so a busy disk held the app. put() never touches the disk itself; a record is readable at once, written or not.
// #654: "Lot numbers follow the pattern CH-sgm-05-date-hour-sequence" was counted as an ID the answer made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPeriodStore } from '../src/main/period-store.ts';
import { claimCheck } from '../src/main/export-lane.ts';

const fileIn = (dir: string) => join(dir, readdirSync(dir)[0]!, 'records.ndjson');
const until = async (f: () => boolean) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(f(), 'in time'); };

test('#651 put() writes nothing itself; every record reads back the same before, while and after it is written', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa651-'));
  const p = createPeriodStore(dir);
  try {
    const n = 30000, data = (i: number) => ({ i, text: `Prüfung ${i} ${'ä'.repeat(i % 90)}` });
    for (let i = 0; i < n; i++) p.put({ sourceId: 's', id: `R${i}`, receivedAt: i, data: data(i) });
    p.put({ sourceId: 's', id: 'R7', receivedAt: 1e9, data: { newest: true } });
    p.put({ sourceId: 's', id: 'R7', receivedAt: 5, data: { older: true } });
    assert.equal(statSync(fileIn(dir)).size, 0, 'nothing was written inside the calls');
    const check = async () => { let c = 0; for (const r of p.values()) { const want = r.id === 'R7' ? { newest: true } : data(Number(r.id.slice(1))); assert.deepEqual(JSON.parse(await r.load()), want); c++; } assert.equal(c, n); };
    await check();
    await until(() => statSync(fileIn(dir)).size > 0); await check();
    let size = -1; await until(() => { const s = statSync(fileIn(dir)).size, same = s === size && s > 2e6; size = s; return same; }); await check();
  } finally { p.close(); }
  await until(() => readdirSync(dir).length === 0);
  rmSync(dir, { recursive: true, force: true });
});

test('#651 close() while records still wait for the disk: the folder is gone, no unhandled error', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa651-'));
  const p = createPeriodStore(dir);
  for (let i = 0; i < 50000; i++) p.put({ sourceId: 's', id: `R${i}`, receivedAt: i, data: { i, pad: 'x'.repeat(200) } });
  await new Promise((r) => setImmediate(r));
  p.close(); p.close();
  await until(() => !existsSync(dir) || readdirSync(dir).length === 0);
  rmSync(dir, { recursive: true, force: true });
});

test('#654 a naming pattern is no ID; an invented ID of the same shape still is', async () => {
  const rec = { anchor: { id: 'CH-sgm-05-2026122211-001' }, entries: [{ informationObjectType: 'MaterialLot', object: { class: 'MaterialLot', id: 'CH-sgm-05-2026122212-002' } }] };
  const check = (t: string) => claimCheck(t, rec, async () => false);
  for (const t of ['CH-sgm-05-date-hour-sequence', 'CH-sgm-05-YYYYMMDDHH-nnn', 'CH-sgm-05-<date>-<seq>']) assert.deepEqual((await check(`Lot numbers follow the pattern ${t}.`)).unknown, [], t);
  assert.deepEqual((await check('Lots CH-sgm-05-2026122213-009 and CH-sgm-05-update-17 are affected.')).unknown, ['CH-sgm-05-2026122213-009', 'CH-sgm-05-update-17']);
});
