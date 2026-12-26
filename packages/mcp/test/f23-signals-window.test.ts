// MCP oracle 0.2.22 F23 "a machine's signals over a window, from UNSaC" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to
// make it pass. Owner's 8D test 20.11.: „Maschinensignale werden weiterhin nicht gelesen … genau dort entscheidet sich D4“; machine_signals
// gave one value at one time, and the Explorer cannot read a window robustly (historyOf reads a subject's OLDEST ≤1000). opt-81 20.11.
// contract unsac.query.signals: { element, from, to, attributes?, lookbackH?, limit?, cursor? } → { element, resolvedFrom, from, to, zone,
// signals: [{ attribute, topic, unit, kind: numeric|state, numeric?: { count, min, max, avg, first, last }, stretches?: [{ value, from,
// to }] }], complete, scanned, ms, groupsTotal, page, next, notes } | { error, why } | { unavailable }.
//   S1 machine_signals with from and to asks the signals port { element, from, to, (match → attributes when the model maps them) } and
//      returns every signal of every page (cursor until next is null)
//   S2 a claim names the window, the element_id, how many signals, scanned; complete false → an unknown with the notes
//   S3 no port / unavailable / error → an unknown with the reason, no signal invented; without from/to machine_signals answers as before
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';

const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
const REF = { branch: 'x', commit: 'x', standard: '' };
type Opts = Parameters<typeof createUnsContext>[2];
const F = '2026-11-20T06:00:00Z', T = '2026-11-20T14:00:00Z';
const SIG = (a: string, kind: string) => kind === 'numeric'
  ? { attribute: a, topic: `t.${a}`, unit: 'CEL', kind, numeric: { count: 10, min: 80, max: 95, avg: 88, first: { value: 81, at: F }, last: { value: 90, at: T } } }
  : { attribute: a, topic: `t.${a}`, unit: null, kind, stretches: [{ value: 'PROG-A', from: F, to: '2026-11-20T09:00:00Z' }, { value: 'PROG-B', from: '2026-11-20T09:00:00Z', to: T }] };

test('S1 S2 every page, said where it comes from', async () => {
  const asked: Record<string, unknown>[] = [];
  const port = async (r: Record<string, unknown>) => {
    asked.push(r);
    if (r['cursor'] === 'c1') return { element: 'factory.werk1.sgm.line-a.sgm-004', from: F, to: T, zone: 'UTC', signals: [SIG('ProgramName', 'state')], complete: false, scanned: 900, ms: 40, groupsTotal: 2, page: { offset: 1, count: 1 }, next: null, notes: ['DryerTemp: no value before 2026-11-20T06:10:00Z'] };
    return { element: 'factory.werk1.sgm.line-a.sgm-004', resolvedFrom: 'machine-identity', from: F, to: T, zone: 'UTC', signals: [SIG('DryerTemp', 'numeric')], complete: false, scanned: 900, ms: 40, groupsTotal: 2, page: { offset: 0, count: 1 }, next: 'c1', notes: ['DryerTemp: no value before 2026-11-20T06:10:00Z'] };
  };
  const a = await createUnsContext(s, REF, { signals: port } as Opts).machineSignals!('sgm-04', { from: Date.parse(F), to: Date.parse(T) });
  assert.equal(asked[0]!['element'], 'sgm-04');
  assert.equal(asked[0]!['from'], new Date(F).toISOString());
  assert.equal(asked[0]!['to'], new Date(T).toISOString());
  assert.deepEqual(asked[1], { cursor: 'c1' });
  const sig = (a.result as unknown as { window?: { signals: { attribute: string }[] } }).window?.signals ?? [];
  assert.deepEqual(sig.map((x) => x.attribute).sort(), ['DryerTemp', 'ProgramName']);
  assert.ok(a.claims.some((c) => c.statement.includes('factory.werk1.sgm.line-a.sgm-004') && c.statement.includes('900') && c.statement.includes(new Date(F).toISOString())), JSON.stringify(a.claims));
  assert.ok(a.unknown.some((u) => /not complete/i.test(u.reason) && u.reason.includes('DryerTemp: no value before')), JSON.stringify(a.unknown));
});

test('S3 not available, never invented', async () => {
  for (const port of [undefined, async () => ({ unavailable: 'no responder on unsac.query.signals' }), async () => ({ error: 'unknown element', why: 'sgm-99 is no machine of the model' })]) {
    const a = await createUnsContext(s, REF, { signals: port } as Opts).machineSignals!('sgm-04', { from: Date.parse(F), to: Date.parse(T) });
    assert.equal((a.result as unknown as { window?: unknown } | undefined)?.window, undefined);
    assert.ok(a.unknown.some((u) => /signals over|unsac\.query\.signals|sgm-99 is no machine/i.test(u.reason)), JSON.stringify(a.unknown));
  }
});

// S4 (own 8D run eightd-1, 20.11. ~20:00Z: machine_signals(sgm-005, at 17:00Z) „timed out“ — the at-read pulled each topic's history
// through historyOf): with a signals port, `at` asks UNSaC for the window ending at `at` and gives each signal the value it held then
// (a state: its last stretch; a numeric: its last value) — written BEFORE the code
test('S4 at a time through the signals query', async () => {
  const at = Date.parse('2026-11-20T17:00:00Z');
  let asked: Record<string, unknown> | undefined;
  const port = async (r: Record<string, unknown>) => { asked = r; return { element: 'factory.werk1.sgm.line-a.sgm-004', from: r['from'], to: r['to'], zone: 'UTC', signals: [SIG('DryerTemp', 'numeric'), SIG('ProgramName', 'state')], complete: true, scanned: 50, next: null, notes: [] }; };
  const a = await createUnsContext(s, REF, { signals: port } as Opts).machineSignals!('sgm-04', { at });
  assert.equal(asked?.['to'], new Date(at).toISOString());
  assert.ok(Date.parse(String(asked?.['from'])) < at);
  const by = (n: string) => a.result?.signals.find((x) => x.attribute === n);
  assert.equal(by('DryerTemp')?.value, 90);
  assert.equal(by('ProgramName')?.value, 'PROG-B');
});

// S5 (opt-81 contract addition, atFrom) — written BEFORE the code: `at` gives an unchanged numeric signal its held value
test('S5 at: a numeric signal unchanged in the window has its held value', async () => {
  const port = async (r: Record<string, unknown>) => ({ element: 'e', from: r['from'], to: r['to'], signals: [{ attribute: 'P', kind: 'numeric', unit: 'BAR', numeric: null, atFrom: { value: 0, at: '2026-11-20T10:32:00Z' } }], complete: true, next: null, notes: [] });
  const a = await createUnsContext(s, REF, { signals: port } as Opts).machineSignals!('sgm-04', { at: Date.parse('2026-11-20T17:00:00Z') });
  const p = a.result?.signals.find((x) => x.attribute === 'P');
  assert.equal(p?.value, 0);
  assert.equal(p?.at, '2026-11-20T10:32:00Z');
});

// S6 (opt-81 bucketMin) — written BEFORE the code: machine_signals with from/to and bucketMin asks UNSaC with bucketMin and keeps the buckets
test('S6 buckets passed and kept', async () => {
  let asked: Record<string, unknown> | undefined;
  const port = async (r: Record<string, unknown>) => { asked = r; return { element: 'e', from: F, to: T, signals: [{ attribute: 'P', kind: 'numeric', unit: 'BAR', numeric: { count: 1, min: 1, max: 1, avg: 1 }, buckets: [{ from: F, to: T, count: 1, min: 1, max: 1, avg: 1 }] }], complete: true, next: null, notes: [] }; };
  const a = await createUnsContext(s, REF, { signals: port } as Opts).machineSignals!('sgm-04', { from: Date.parse(F), to: Date.parse(T), bucketMin: 15 } as never);
  assert.equal(asked?.['bucketMin'], 15);
  assert.equal((a.result?.window?.signals[0] as unknown as { buckets?: unknown[] }).buckets?.length, 1);
});

// #663 (tag run v0.3.9): UNS-as-Code did not answer once in time (its hub's disk stood still); a minute later the same question got its answer
test('#663 a signals query not answered in time, or met by a busy UNS-as-Code, is asked once more — a refusal or a missing UNS-as-Code is not', async () => {
  const good = { element: 'e', signals: [SIG('DryerTemp', 'numeric')], complete: true, next: null };
  const run = async (...replies: Record<string, unknown>[]) => {
    let n = 0;
    const a = await createUnsContext(s, REF, { signals: async () => replies[Math.min(n++, replies.length - 1)] } as Opts).machineSignals!('sgm-04', { from: Date.parse(F), to: Date.parse(T) });
    return { asked: n, rows: a.result?.window?.signals.length ?? 0, why: a.unknown.map((u) => u.reason).join() };
  };
  const late = { unavailable: 'no answer within 60 s', timedOut: true };
  for (const first of [late, { error: 'busy', why: '4 queries are running' }]) assert.deepEqual(await run(first, good), { asked: 2, rows: 1, why: '' });
  const never = await run(late);
  assert.equal(never.asked, 2); assert.equal(never.rows, 0); assert.match(never.why, /did not answer the signals query in time/);
  for (const no of [{ unavailable: 'no responder' }, { error: 'unknown element', why: 'no machine' }]) assert.equal((await run(no)).asked, 1);
});
