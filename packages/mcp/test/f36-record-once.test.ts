// MCP 0.2.22 F36 (opt-b3, 24.11.2026): own 8D run on PROD 23.11. — an order with 5,559 lots and 280 inspection lots is a work record of 32
// pages (8 MB). Every work_record call (the head, then each type a page at a time) fetched all 32 pages again. One record is built once
// and kept for the same spec, anchor and window; a failed one is asked again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUnsContext } from '../src/tools.ts';

const REF = { branch: 'next', commit: 'abc1234', standard: '7.0.0' };
const page = (n: number) => ({ workRecordSpecificationID: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' }, complete: true, entries: [{ informationObjectType: 'MaterialLot', object: { id: `CH-${n}` } }], next: n < 2 ? `c${n + 1}` : null });

test('R1 the same record asked three times: its pages are fetched once', async () => {
  let asked = 0;
  const record = async (r: Record<string, unknown>) => { asked++; return page(typeof r['cursor'] === 'string' ? Number(String(r['cursor']).slice(1)) : 0); };
  const ctx = createUnsContext({} as never, REF, { record });
  const req = { spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } };
  const [a, b] = await Promise.all([ctx.workRecord!(req), ctx.workRecord!(req)]);
  const c = await ctx.workRecord!(req);
  assert.equal(asked, 3, 'three pages, once');
  for (const x of [a, b, c]) assert.equal((x.result!['entries'] as unknown[]).length, 3);
  await ctx.workRecord!({ ...req, anchor: { type: 'ProductionOrder', id: 'PO-2' } });
  assert.equal(asked, 6, 'another anchor is another record');
});

test('R2 a record that failed is asked again', async () => {
  let asked = 0;
  const record = async () => { asked++; return asked === 1 ? { unavailable: 'TIMEOUT' } : page(2); };
  const ctx = createUnsContext({} as never, REF, { record });
  const req = { spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } };
  assert.equal((await ctx.workRecord!(req)).result, undefined);
  await new Promise((r) => setImmediate(r));
  assert.ok((await ctx.workRecord!(req)).result !== undefined);
  assert.equal(asked, 2);
});

test('R3 a record shorter than its own counts is asked once more; a gap that stays is said per type and the record is not complete', async () => {
  const counts = { MaterialLot: 2, InspectionLot: 1 };
  const full = { counts, complete: true, notes: [], entries: [{ informationObjectType: 'MaterialLot' }, { informationObjectType: 'MaterialLot' }, { informationObjectType: 'InspectionLot' }], next: null };
  const cut = { ...full, entries: full.entries.slice(0, 2) };
  let asked = 0;
  const ctxA = createUnsContext({} as never, REF, { record: async () => (++asked === 1 ? cut : full) });
  const a = await ctxA.workRecord!({ spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } });
  assert.equal(asked, 2);
  assert.equal((a.result!['entries'] as unknown[]).length, 3);
  assert.notEqual(a.result!['complete'], false);
  const ctxB = createUnsContext({} as never, REF, { record: async () => cut });
  const b = await ctxB.workRecord!({ spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } });
  assert.equal(b.result!['complete'], false);
  assert.deepEqual(b.result!['notes'], ['not all entries came: InspectionLot: 0 of 1 entries came']);
  assert.ok(b.unknown.some((u) => /InspectionLot: 0 of 1/.test(u.reason)));
});

test('R4 a record UNSaC calls incomplete (its walk stopped at its time budget) is asked once more; the complete second walk is given', async () => {
  let asked = 0;
  const cutRec = { counts: { MaterialLot: 1 }, complete: false, notes: ['walk stopped after 20000 ms'], entries: [{ informationObjectType: 'MaterialLot' }], next: null };
  const whole = { counts: { MaterialLot: 1, InspectionLot: 1 }, complete: true, notes: [], entries: [{ informationObjectType: 'MaterialLot' }, { informationObjectType: 'InspectionLot' }], next: null };
  const ctx = createUnsContext({} as never, REF, { record: async () => (++asked === 1 ? cutRec : whole) });
  const a = await ctx.workRecord!({ spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } });
  assert.equal(asked, 2);
  assert.equal(a.result!['complete'], true);
  assert.equal((a.result!['entries'] as unknown[]).length, 2);
});

// QA review rc2 (8D on the live demo broker): UNSaC's walk failed on a hub TIMEOUT ({"error":"failed","why":"TIMEOUT"}, 34 bytes after
// 11.6 s, the hub busy filling its index); the same call a minute later took 3.5 s. The comparison went without its record.
test('R5 a record that failed on the hub moment (a TIMEOUT inside the walk, a busy gate) is asked again in the same call; a refusal is not', async () => {
  let asked = 0;
  const ctx = createUnsContext({} as never, REF, { record: async () => (++asked === 1 ? { error: 'failed', why: 'TIMEOUT' } : page(2)) });
  const a = await ctx.workRecord!({ spec: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' } });
  assert.equal(asked, 2);
  assert.ok(a.result !== undefined, JSON.stringify(a.unknown));
  let refused = 0;
  const ctxB = createUnsContext({} as never, REF, { record: async () => { refused++; return { error: 'unknown spec', why: 'x is no work record specification of the model' }; } });
  const b = await ctxB.workRecord!({ spec: 'x', anchor: { type: 'ProductionOrder', id: 'PO-1' } });
  assert.equal(refused, 1);
  assert.equal(b.result, undefined);
});
