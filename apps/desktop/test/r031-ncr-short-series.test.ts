// K1 night 2 QA review (fix/030-k1-night1-stall @ f482887, 8D report, 02.12.2026): both answers named the order's three NCRs, the
// evaluation scored two of them ✗ on both sides. The answers wrote the series in the two ways people shorten a list of long numbers:
//   Export:  "NCR-AUTO-QMLOT-A-sgm-06-2026-12-02T1723, T1738 and T1821"  — the first in full, the next ones by their end only, no "…"
//   UNSaC:   "NCR-AUTO-…T1723, …T1738 and …T1821"                        — already the first shortened, the stem nowhere in full
// S1/S2: both series state all three NCRs. S3–S6 (twins): an end piece alone, a stem of another lot, an end piece that is no ID's end,
// and an end outside a list do not state an ID. Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idStated, ncrStated } from '../src/main/export-lane.ts';

const stem = 'NCR-AUTO-QMLOT-A-sgm-06-2026-12-02';
const ids = ['T1723', 'T1738', 'T1821'].map((t) => `${stem}${t}`);

test('S1 a series written as "<full ID>, T1738 and T1821" states every ID of it', () => {
  const text = `Nonconformance reports: ${stem}T1723, T1738 and T1821 — all auto-NCRs for rejected lots.`;
  for (const id of ids) assert.ok(idStated(text, id), id);
  for (const id of ids) assert.ok(ncrStated(text, id), `ncrStated ${id}`);
});

test('S2 a series written as "NCR-AUTO-…T1723, …T1738 and …T1821" states every ID of it', () => {
  const text = 'Three NCRs were raised: NCR-AUTO-…T1723, …T1738 and …T1821 (critical).';
  for (const id of ids) assert.ok(idStated(text, id), id);
});

test('S3 an end piece alone, without the stem in the answer, states no ID', () => {
  assert.equal(idStated('Shift notes: T1738 and T1821 were the times of the checks.', ids[1]!), false);
  assert.equal(idStated('Shift notes: …T1738 was late.', ids[1]!), false);
});

test('S4 the series of another lot does not state this lot\'s NCRs', () => {
  const other = 'NCR-AUTO-QMLOT-B-sgm-06-2026-12-02';
  assert.equal(idStated(`NCRs: ${other}T1723, T1738 and T1821.`, ids[1]!), false);
  assert.equal(idStated('NCRs: NCR-AUTO-QMLOT-B-…T1723, …T1738.', ids[1]!), false);
});

test('S5 a piece that is no end of the ID states nothing', () => {
  assert.equal(idStated(`NCRs: ${stem}T1723, T9999 and T1821.`, `${stem}T1738`), false);
});

test('S6 an end piece outside the list of the full ID (another sentence) does not borrow its stem', () => {
  assert.equal(idStated(`The lot is ${stem}T1723. At T1738 the machine stopped.`, ids[1]!), false);
});
