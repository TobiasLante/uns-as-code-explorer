// Desktop oracle 0.2.22 SX "the order's machine signals as a file in both lanes" (opt-b3, 20.11.2026) — written BEFORE the code; never edit
// it to make it pass. Owner's 8D review 20.11.: „Maschinensignale werden weiterhin nicht gelesen … genau dort entscheidet sich D4“; own run
// eightd-1: the plant lane's machine_signals timed out, the plain lane had only the last value of each signal. Whether Claude calls a tool is
// Claude's choice — the data must be in the folder. Before an 8D run the Explorer asks UNSaC's signals query for every machine the order's
// confirmations name, over the window of the order's records, and both lanes get the same file (owner: „gleiche daten“):
//   X1 one call per machine the order's responses name (resolved machines only), window = the earliest and latest time of the order's
//      response records
//   X2 machine-signals-window.csv: machine, attribute, kind, unit, value, from, to, count, min, max, avg — a state gives one row per
//      stretch, a numeric one row with its statistics
//   X3 the notes name what is not complete or not available (UNSaC's notes, a machine without an answer) — nothing invented
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signalsExport } from '../src/main/signals-export.ts';

const F = '2026-11-20T16:14:29Z', T = '2026-11-20T18:46:00Z';
const oc = { responses: [{ label: 'BdeConfirmation', count: 2, byMachine: { 'sgm-005': 2, 'xx (not in the model)': 1 }, ids: ['B1', 'B2'] }] };
const recs = [
  { id: 'B1', data: { actual_start_time: F, actual_end_time: '2026-11-20T16:15:00Z', good_qty: 1 } },
  { id: 'B2', data: { actual_start_time: '2026-11-20T18:45:00Z', actual_end_time: T, good_qty: 1 } },
];

test('X1 X2 X3 the signals file of the order', async () => {
  const calls: { m: string; from?: number; to?: number }[] = [];
  const ms = async (m: string, o: { from?: number; to?: number }) => {
    calls.push({ m, ...o });
    return { result: { elementId: 'factory.werk1.sgm.line-a.sgm-005', signals: [], window: { from: F, to: T, complete: false, scanned: 9, signals: [
      { attribute: 'ToolRef', kind: 'state' as const, unit: null, stretches: [{ value: 'MOLD-A', from: F, to: '2026-11-20T17:00:00Z' }, { value: 'MOLD-B', from: '2026-11-20T17:00:00Z', to: T }] },
      { attribute: 'DryerTemp', kind: 'numeric' as const, unit: 'CEL', numeric: { count: 30, min: 78, max: 95, avg: 86.5 } },
    ] } }, claims: [], unknown: [{ question: 'q', reason: 'not complete: DryerTemp: no value before 16:20' }] };
  };
  const x = await signalsExport(oc, (id) => recs.find((r) => r.id === id), ms);
  assert.deepEqual(calls.map((c) => c.m), ['sgm-005']);
  assert.equal(calls[0]!.from, Date.parse(F));
  assert.equal(calls[0]!.to, Date.parse(T));
  // oracle fix before green (opt-b3): the Explorer's CSVs end lines with CRLF (RFC 4180), as every export
  const rows = x.file.text.trim().split(/\r?\n/);
  assert.equal(rows[0], 'machine,attribute,kind,unit,value,from,to,count,min,max,avg');
  assert.equal(rows.filter((r) => r.includes(',ToolRef,')).length, 2);
  assert.ok(rows.some((r) => r.startsWith('factory.werk1.sgm.line-a.sgm-005,DryerTemp,numeric,CEL,,') && r.endsWith(',30,78,95,86.5')), rows.join('\n'));
  assert.equal(x.file.name, 'machine-signals-window.csv');
  assert.ok(x.notes.some((n) => n.includes('DryerTemp: no value before')), x.notes.join('\n'));
});

test('X3 not available: no file rows, said so', async () => {
  const ms = async () => ({ result: undefined, claims: [], unknown: [{ question: 'q', reason: 'the signals over a window are not available on this broker (no responder)' }] });
  const x = await signalsExport(oc, (id) => recs.find((r) => r.id === id), ms);
  assert.equal(x.file.text.trim().split(/\r?\n/).length, 1);
  assert.ok(x.notes.some((n) => /sgm-005/.test(n) && /not available/.test(n)), x.notes.join('\n'));
});

// X4 (opt-81 20.11., contract addition from a real case: the edges send on change — a numeric signal unchanged in the window has numeric
// null and atFrom { value, at }, "<attr>: unchanged in the window, <value> since <at>") — written BEFORE the code: such a signal is one row
// with its held value, from its time to the window's end; never "no data"
test('X4 a numeric signal unchanged in the window', async () => {
  const ms = async () => ({ result: { elementId: 'e', signals: [], window: { from: F, to: T, complete: true, signals: [
    { attribute: 'Act_Pressure_Mould#3', kind: 'numeric' as const, unit: 'BAR', numeric: null, atFrom: { value: 0, at: '2026-11-20T10:32:00Z' } },
  ] } }, claims: [], unknown: [] });
  const x = await signalsExport(oc, (id) => recs.find((r) => r.id === id), ms as never);
  const rows = x.file.text.trim().split(/\r?\n/);
  assert.ok(rows.some((r) => r === `e,Act_Pressure_Mould#3,numeric,BAR,0,2026-11-20T10:32:00Z,${T},,,,`), rows.join('\n'));
});

// X5 (own 8D run eightd-2: „the signal export only summarises the whole window, so I could not line scrap up with pressure or temperature
// over time“; opt-81 20.11.: bucketMin live, numeric items carry buckets [{ from, to, count, min, max, avg }]) — written BEFORE the code:
// the order's file asks 15-minute buckets (at most 48, else the next size that fits) and writes one row per bucket of a numeric signal
test('X5 numeric signals in time buckets', async () => {
  const asked: { bucketMin?: number }[] = [];
  const ms = async (_m: string, o: { from: number; to: number; bucketMin?: number }) => {
    asked.push(o);
    return { result: { elementId: 'e', signals: [], window: { from: F, to: T, complete: true, signals: [
      { attribute: 'P', kind: 'numeric' as const, unit: 'BAR', numeric: { count: 4, min: 1, max: 9, avg: 5 }, buckets: [{ from: F, to: '2026-11-20T16:29:29Z', count: 2, min: 1, max: 3, avg: 2 }, { from: '2026-11-20T16:29:29Z', to: '2026-11-20T16:44:29Z', count: 0, min: null, max: null, avg: null }] },
    ] } }, claims: [], unknown: [] };
  };
  const x = await signalsExport(oc, (id) => recs.find((r) => r.id === id), ms as never);
  assert.equal(asked[0]!.bucketMin, 15);
  const rows = x.file.text.trim().split(/\r?\n/);
  assert.ok(rows.includes(`e,P,numeric,BAR,,${F},2026-11-20T16:29:29Z,2,1,3,2`), rows.join('\n'));
  assert.ok(rows.includes('e,P,numeric,BAR,,2026-11-20T16:29:29Z,2026-11-20T16:44:29Z,0,,,'), rows.join('\n'));
});
