// #661 #662 (tag run v0.3.9): the window stood still for 1.1 s, 34 ms of it computing — the period's records were read back from the disk one by one
// inside the call that asked for them, so a busy disk held the app. A record on disk is read beside the app; records asked for together share reads.
// #663: UNS-as-Code did not answer the machine signals in time; the model side went without them and the preparation did not say so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPeriodStore } from '../src/main/period-store.ts';
import { signalsStepDetail } from '../src/main/signals-export.ts';

const until = async (f: () => boolean) => { for (let i = 0; i < 600 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(f(), 'in time'); };
const N = 20000;
const data = (i: number) => ({ i, text: `Prüfung ${i} ${'ä'.repeat(i % 90)}` });
/** a store whose records all lie on disk */
async function onDisk() {
  const dir = mkdtempSync(join(tmpdir(), 'qa661-'));
  const p = createPeriodStore(dir);
  let bytes = 0;
  for (let i = 0; i < N; i++) { p.put({ sourceId: 's', id: `R${i}`, receivedAt: i, data: data(i) }); bytes += Buffer.byteLength(JSON.stringify(data(i))) + 1; }
  const file = join(dir, readdirSync(dir)[0]!, 'records.ndjson');
  await until(() => statSync(file).size === bytes);
  await new Promise((r) => setTimeout(r, 20));   // the last write has reported back
  return { dir, p };
}

test('#661 a record on disk is never read inside the call; any order, far apart or side by side, gives each record its own text', async () => {
  const { dir, p } = await onDisk();
  try {
    const all = [...p.values()];
    assert.ok(all.every((r) => { const t = r.load(); if (typeof t === 'string') return false; t.catch(() => undefined); return true; }), 'no record is read at once');
    const mixed = [...all].sort((a, b) => (Number(a.id.slice(1)) * 7919) % N - (Number(b.id.slice(1)) * 7919) % N);
    for (const list of [mixed, mixed.slice(0, 50), [all[0]!, all[N - 1]!]]) {
      const texts = await Promise.all(list.map((r) => r.load()));
      list.forEach((r, i) => assert.deepEqual(JSON.parse(texts[i]!), data(Number(r.id.slice(1)))));
    }
  } finally { p.close(); }
  await until(() => readdirSync(dir).length === 0);
  rmSync(dir, { recursive: true, force: true });
});

test('#661 close() during a read: the read ends whole, later ones say so, the folder is gone', async () => {
  const { dir, p } = await onDisk();
  const all = [...p.values()], first = all[5]!.load();
  await Promise.resolve(); await Promise.resolve();
  p.close();
  assert.deepEqual(JSON.parse(await first), data(5));
  await assert.rejects(async () => all[6]!.load(), /closed/);
  await until(() => readdirSync(dir).length === 0);
  rmSync(dir, { recursive: true, force: true });
});

test('#663 the preparation says how many signal rows came and what is missing', () => {
  assert.equal(signalsStepDetail(7258, []), '7,258 rows');
  assert.equal(signalsStepDetail(0, ['sgm-04: UNS-as-Code did not answer']), '0 rows — not complete: sgm-04: UNS-as-Code did not answer');
});
