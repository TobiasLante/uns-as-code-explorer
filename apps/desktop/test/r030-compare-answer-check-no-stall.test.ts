// 0.3.0 (QA journey on v0.3.0-rc2, live demo broker ~178 k topics, 5.7 M index pointers: "the main process stalls 1,370 and 1,362 ms right
// when an answer finishes, 1,255 ms right after the preparation"): when both lanes are done, each answer is checked against the work record
// (claimCheck: every ID in the text against the record, the rest against the hub; factCheck: the case's core facts from the record). Here a
// broker with UNSaC (the order's work record with ~3,000 entries: confirmations, material lots, inspection lots, NCRs, job orders), the plant's
// ~245 k records and ~40 k signal topics, and a stand-in for claude whose answer (~8 kB) names ~50 IDs — orders, lots, confirmations and
// machines, some in the record, some only on the hub, some made up. From Run both until both answers are checked: the longest stall of the
// app stays well under the QA limit of 1 s, both during the preparation and during the check.
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iso, plant } from './r030-plant-data.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-r030-check-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
const ORDER = 'CO-FILL-7';

// the answer both lanes give: ~8 kB, ~50 IDs
function answer(): string {
  const inRecord = [...Array.from({ length: 12 }, (_, i) => `BDE-FILL-${7 + 3000 * i}`), ...Array.from({ length: 8 }, (_, i) => `CH-FILL-${7 + 3000 * i}`), ...Array.from({ length: 6 }, (_, i) => `QL-FILL-${7 + 3000 * i}`), 'NCR-FILL-7-0', 'NCR-FILL-7-1'];
  const onHub = [...Array.from({ length: 6 }, (_, i) => `CO-FILL-${100 + i * 37}`), ...Array.from({ length: 5 }, (_, i) => `BDE-FILL-${50_001 + i * 911}`), ...Array.from({ length: 3 }, (_, i) => `CH-FILL-${12_001 + i * 77}`)];
  const madeUp = [...Array.from({ length: 5 }, (_, i) => `CH-FILL-${900_000 + i}`), ...Array.from({ length: 3 }, (_, i) => `QL-FILL-${800_000 + i}`), 'BDE-FILL-7000001'];
  const machines = ['sgm-04', 'sgm-004', 'sgm-07', 'sgm-007', 'sgm-05', 'cnc-01'];
  const ids = [...inRecord, ...onHub, ...madeUp, ...machines];
  const lines = [`# 8D for order ${ORDER}`, '', '| ID | what | note |', '|---|---|---|'];
  for (const [i, id] of ids.entries()) lines.push(`| ${id} | ${['confirmation', 'material lot', 'inspection lot', 'order', 'machine'][i % 5]} | good 1,971 and scrap 23 on the shift, decided ACCEPT; rework none; the lot went to WH1-${i} |`);
  let text = lines.join('\n') + '\n\n';
  while (text.length < 8000) text += `D4: the root cause sits on ${machines[text.length % machines.length]} where ${ids[text.length % ids.length]} was confirmed with 1,971 good parts and 23 scrap; the inspection lots decided ACCEPT 421 times and REJECT 6 times.\n`;
  return text;
}

function fakeClaude(): string {
  const path = join(dir, 'claude');
  writeFileSync(join(dir, 'answer.txt'), answer());
  writeFileSync(path, `#!${process.execPath}
const text = require('node:fs').readFileSync(${JSON.stringify(join(dir, 'answer.txt'))}, 'utf8');
process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: text }) + '\\n'); });
`);
  chmodSync(path, 0o755);
  return path;
}

// the order's work record as UNSaC gives it: ~3,000 entries
function workRecord(spec: unknown): Record<string, unknown> {
  const p = (to: string, relationship: string) => [{ from: 'ProductionOrder', to, relationship, direction: 'in', proven: true }];
  const entries: unknown[] = [{ informationObjectType: 'ProductionOrder', object: { class: 'ProductionOrder', sourceId: 'erp-production-orders', id: ORDER }, anchor: true, data: { production_order_no: ORDER, machine_ref: 'sgm-07', article_ref: '_V4_7', status: 'Running' } }];
  for (let k = 0; k < 40; k++) { const i = 7 + 3000 * k; entries.push({ informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `BDE-FILL-${i}` }, path: p('BdeConfirmation', 'FOR_ORDER'), data: { confirmation_no: `BDE-FILL-${i}`, production_order_no: ORDER, machine_ref: `sgm-0${i % 9}`, article_ref: '_V4_7', shift: 'FS', good_qty: i % 40, scrap_qty: i % 3, actual_end_time: iso(i) } }); }
  for (let i = 0; i < 1500; i++) entries.push({ informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `BDE-X-${i}` }, path: p('BdeConfirmation', 'FOR_ORDER'), data: { confirmation_no: `BDE-X-${i}`, production_order_no: ORDER, machine_ref: `sgm-0${i % 9}`, article_ref: '_V4_7', shift: ['FS', 'SS', 'NS'][i % 3]!, good_qty: i % 40, scrap_qty: i % 3, actual_end_time: iso(i) } });
  for (let k = 0; k < 7; k++) { const i = 7 + 3000 * k; entries.push({ informationObjectType: 'MaterialLot', object: { class: 'MaterialLot', sourceId: 'erp-material-lots', id: `CH-FILL-${i}` }, path: p('MaterialLot', 'PRODUCED_BY'), data: { material_lot_no: `CH-FILL-${i}`, workorder_ref: ORDER, job_order_ref: `${ORDER}.10`, location_ref: `WH1-${i % 300}`, quantity: i % 20 } }); }
  for (let i = 0; i < 600; i++) entries.push({ informationObjectType: 'MaterialLot', object: { class: 'MaterialLot', sourceId: 'erp-material-lots', id: `CH-X-${i}` }, path: p('MaterialLot', 'PRODUCED_BY'), data: { material_lot_no: `CH-X-${i}`, workorder_ref: ORDER, job_order_ref: `${ORDER}.10`, location_ref: `WH1-${i % 300}`, quantity: i % 20 } });
  for (let k = 0; k < 10; k++) { const i = 7 + 3000 * k; entries.push({ informationObjectType: 'InspectionLot', object: { class: 'InspectionLot', sourceId: 'sim-v5-qms-inspections', id: `QL-FILL-${i}` }, path: p('InspectionLot', 'FOR_ORDER'), data: { lot_no: `QL-FILL-${i}`, order_ref: ORDER, machine_ref: `sgm-0${i % 9}`, decision: 'ACCEPT' } }); }
  for (let i = 0; i < 800; i++) entries.push({ informationObjectType: 'InspectionLot', object: { class: 'InspectionLot', sourceId: 'sim-v5-qms-inspections', id: `QL-X-${i}` }, path: p('InspectionLot', 'FOR_ORDER'), data: { lot_no: `QL-X-${i}`, order_ref: ORDER, machine_ref: `sgm-0${i % 9}`, decision: i % 50 === 0 ? 'REJECT' : 'ACCEPT' } });
  for (let i = 0; i < 20; i++) entries.push({ informationObjectType: 'OperationsEvent', object: { class: 'Ncr', sourceId: 'sim-v5-qms-ncrs', id: `NCR-FILL-7-${i}` }, path: p('Ncr', 'RECORDS'), data: { ncr_no: `NCR-FILL-7-${i}`, inspection_lot_ref: `QL-X-${i * 50}`, machine_ref: `sgm-0${i % 9}` } });
  for (let i = 0; i < 40; i++) entries.push({ informationObjectType: 'JobOrder', object: { class: 'JobOrder', sourceId: 'erp-job-orders', id: `JO-X-${i}` }, path: p('JobOrder', 'FOR_ORDER'), data: { job_order_no: `JO-X-${i}`, workorder_ref: ORDER, machine_ref: `sgm-0${i % 9}`, start_planned: iso(i) } });
  // PIN MOVED (LEAD 04.12.2026, K1 night 3 fix "an incomplete record says so in the preparation line"): the fixture's counts named a
  // pseudo class "entries"; UNSaC counts per information object type (apps/unsac/server/record.mjs:386 counts[x.type]), so the app read
  // "entries: 0 of 3018 came" and — since the fix shows it — said "not complete" for a complete record. The counts now say what UNSaC says.
  const counts: Record<string, number> = {};
  for (const e of entries as { informationObjectType: string }[]) counts[e.informationObjectType] = (counts[e.informationObjectType] ?? 0) + 1;
  return { workRecordSpecificationID: spec, anchor: { type: 'ProductionOrder', id: ORDER }, entries, counts, complete: true, ms: 40,
    views: { signals: { machines: ['sgm-004', 'sgm-005'].map((e) => ({ element: e, request: { element: `werk1.sgm.line-a.${e}`, from: iso(0), to: iso(5000) } })) } } };
}

// failFirst: the first record queries fail as UNSaC failed on the live demo broker (a hub TIMEOUT inside its walk)
function broker(recorded: { topic: string; payload: string; receivedAt: number }[], failFirst = 0): unknown {
  const enc = new TextEncoder();
  let asked = 0;
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) {
      for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
      for (const x of plant()) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
    },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async queryRecord(req: Record<string, unknown>) { return ++asked <= failFirst ? { error: 'failed', why: 'TIMEOUT' } : workRecord(req['spec']); },
    async queryWindow() { return { groups: Array.from({ length: 900 }, (_, i) => ({ key: { production_order_no: `CO-FILL-${i}`, shift: 'FS', '@day:actual_end_time': '2026-11-17', machine_ref: `sgm-0${i % 9}` }, sums: { good_qty: { value: i }, scrap_qty: { value: 0 }, rework_qty: { value: 0 } } })), next: null, complete: true, scanned: 140_000 }; },
    async querySignals(req: Record<string, unknown>) { return { elementId: req['element'], from: req['from'], to: req['to'], complete: true, scanned: 10, signals: [], next: null }; },
    async close() {},
  };
}

async function setUp(failFirst = 0): Promise<H> {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  const claudeDir = join(dir, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  writeFileSync(join(claudeDir, 'unsac-context', 'references', 'a.md'), 'a\n');
  // the engine as the build puts it beside the app (~95 files, copied into both lanes)
  cpSync(join(root, 'vendor', 'claude-for-manufacturing'), join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  const recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time) }; });
  const { createHandlers } = await import('../src/main/handlers.ts');
  const env: Record<string, unknown> = { claude: { find: () => fakeClaude(), spawn, workDir: join(dir, 'work') }, claudeDir, mcp: undefined, connectorFor: () => broker(recorded, failFirst) };
  const h = createHandlers(env as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  const c = await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' });
  assert.equal(c.ok, true, JSON.stringify(c));
  return h;
}

test('C1 both answers checked against a ~3,000-entry work record on a broker with ~245 k records: no stall near 1 s, neither at the end of the preparation nor during the check', { timeout: 600_000 }, async (t) => {
  const h = await setUp();
  await h['setClaudeContext']!(true);
  const qs = await h['compareQuestions']!() as { id: string; en: string }[];
  const q = qs.find((x) => x.id === '8d')!;
  let phase: 'prep' | 'check' = 'prep';
  const max = { prep: 0, check: 0 };
  const stalls: string[] = [];
  let last = Date.now();
  const tick = setInterval(() => { const gap = Date.now() - last - 10; if (gap > 200) stalls.push(`${phase} ${gap} ms`); max[phase] = Math.max(max[phase], gap); last = Date.now(); }, 10);
  let st: { claims?: { plain: { proven: string[]; unrelated: string[]; unknown: string[] }; plant: unknown }; facts?: unknown; claimsNote?: string } | undefined;
  try {
    const r = await h['compareStart']!(q.en);
    assert.equal(r.ok, true, JSON.stringify(r));
    phase = 'check';
    for (let i = 0; i < 1200; i++) { st = await h['compareState']!(); if (st?.claims !== undefined || st?.claimsNote !== undefined) break; await new Promise((ok) => setTimeout(ok, 50)); }
    await new Promise((ok) => setTimeout(ok, 50));
  } finally { clearInterval(tick); }
  await h['compareStop']!();
  await h['disconnect']!();
  const message = `longest stall: preparation ${max.prep} ms, answer check ${max.check} ms (stalls > 200 ms: ${stalls.join(', ') || 'none'})`;
  t.diagnostic(message);
  assert.equal(st?.claimsNote, undefined, st?.claimsNote);
  assert.ok(st?.claims !== undefined, 'the answers were checked');
  // the check itself still does its job: IDs of the record proven, IDs only on the hub unrelated, made-up IDs unknown
  const c = st!.claims!.plain;
  assert.ok(c.proven.includes('BDE-FILL-7') && c.proven.includes('NCR-FILL-7-0'), JSON.stringify(c));
  assert.ok(c.unrelated.includes('CO-FILL-100') && c.unrelated.includes('BDE-FILL-50001'), JSON.stringify(c));
  assert.ok(c.unknown.includes('CH-FILL-900000'), JSON.stringify(c));
  assert.ok(max.prep < 500, message);
  assert.ok(max.check < 500, message);
});

// QA review rc2: question 0 (8D) — "No work record for this question — nothing to check the answers against", although the plant lane's own
// work_record call got the record (70 confirmations, 10 inspection lots, 1 NCR). UNSaC failed the preparation's query on a hub TIMEOUT
// (its log: "query unsac.query.record: failed after 11602 ms — TIMEOUT"). Here every record query while preparing fails the same way (the
// first and both asked again); once both answers are done the record is asked again and both answers are checked against it.
test('C2 the work record UNSaC could not build while preparing (hub TIMEOUT) is asked again when the answers are done: both answers are checked', { timeout: 600_000 }, async () => {
  const h = await setUp(3);
  await h['setClaudeContext']!(true);
  const qs = await h['compareQuestions']!() as { id: string; en: string }[];
  const r = await h['compareStart']!(qs.find((x) => x.id === '8d')!.en);
  assert.equal(r.ok, true, JSON.stringify(r));
  const prog = await h['compareProgress']!() as { steps: { text: string; detail?: string }[] };
  const wr = prog.steps.find((x) => /work record/.test(x.text));
  assert.match(wr?.detail ?? '', /not built: .*TIMEOUT/, JSON.stringify(prog.steps));
  let st: { claims?: { plain: { proven: string[] } }; facts?: unknown; claimsNote?: string; checking?: boolean; inputs?: { record?: { spec: string } } } | undefined;
  for (let i = 0; i < 1200; i++) { st = await h['compareState']!(); if (st?.claims !== undefined || st?.claimsNote !== undefined) break; await new Promise((ok) => setTimeout(ok, 50)); }
  await h['compareStop']!();
  await h['disconnect']!();
  assert.equal(st?.claimsNote, undefined, st?.claimsNote);
  assert.ok(st?.claims?.plain.proven.includes('BDE-FILL-7'), JSON.stringify(st?.claims));
  assert.ok(st?.facts !== undefined, 'the core facts scored');
  assert.equal(st?.inputs?.record?.spec, '8d-order', 'the pane names the record the answers were checked against');
  assert.notEqual(st?.checking, true);
  // QA review nightly 29.11.: the preparation line kept saying "not built" although the record came after the answers
  const after = await h['compareProgress']!() as { steps: { text: string; detail?: string }[] };
  assert.match(after.steps.find((x) => /work record/.test(x.text))?.detail ?? '', /^built after the answers: [\d,]+ entries$/, JSON.stringify(after.steps));
});
