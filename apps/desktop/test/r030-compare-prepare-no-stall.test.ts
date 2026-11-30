// 0.3.0 (QA journey on v0.3.0-rc1, live demo broker ~285 k topics: "the main process stalls up to 3058 ms during Compare (limit 1000 ms) —
// 3058, 1017, 1003, 1380 ms" while a comparison was preparing): Run both prepares the lanes — the questions, the systems' exports, the
// bridge files for Claude for Manufacturing, the model's gaps for the tools, the lanes' folders — over every record and topic the session
// holds. Here the recorded plant plus ~245 k records of the plant's systems and ~60 k signal topics, and a comparison started with a stand-in
// for claude: from Run both until both sessions started, the longest stall of the app stays under the QA limit of 1 s. P1: the records in
// the app's own session (no broker, the bridge sums the records itself); P2: a broker with UNSaC as the QA journey had it (the order's work
// record with ~3,000 entries, the window query, the signals query, the model's gaps for the tools).
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-r030-prep-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
import { iso, plant } from './r030-plant-data.ts';

function fakeClaude(): string {
  const path = join(dir, 'claude');
  writeFileSync(path, `#!${process.execPath}
process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: 'ok' }) + '\\n'); });
`);
  chmodSync(path, 0o755);
  return path;
}

async function setUp(connected: boolean): Promise<H> {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  // the skill and the engine the lanes get, as the build puts them beside the app (a stand-in: the lanes' folders only need them there)
  const claudeDir = join(dir, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  writeFileSync(join(claudeDir, 'unsac-context', 'references', 'a.md'), 'a\n');
  mkdirSync(join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  writeFileSync(join(claudeDir, 'claude-for-manufacturing', 'README.md'), 'engine\n');
  const recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; });
  const { createHandlers } = await import('../src/main/handlers.ts');
  const env: Record<string, unknown> = { claude: { find: () => fakeClaude(), spawn, workDir: join(dir, connected ? 'work2' : 'work1') }, claudeDir, mcp: undefined };
  if (connected) env['connectorFor'] = () => broker(recorded);
  const h = createHandlers(env as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  if (connected) { const c = await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' }); assert.equal(c.ok, true, JSON.stringify(c)); return h; }
  await h['ingestForTest']!(recorded);
  let batch: { topic: string; payload: string; receivedAt: number }[] = [];
  for (const x of plant()) { batch.push(x); if (batch.length === 20_000) { await h['ingestForTest']!(batch); batch = []; } }
  await h['ingestForTest']!(batch);
  return h;
}
// a broker with UNSaC: every message at the subscribe, the scan done; the work record of an order (its ~3,000 records), the window sums, the signals
function broker(recorded: { topic: string; payload: string; receivedAt: number }[]): unknown {
  const enc = new TextEncoder();
  const order = 'CO-FILL-7';
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) {
      for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
      for (const x of plant()) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
    },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async queryRecord(req: Record<string, unknown>) {
      const entries: unknown[] = [{ informationObjectType: 'ProductionOrder', object: { class: 'ProductionOrder', sourceId: 'erp-production-orders', id: order }, anchor: true, data: { production_order_no: order, machine_ref: 'sgm-07' } }];
      for (let i = 7; i < 140_000 && entries.length < 3000; i += 3000) entries.push({ informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `BDE-FILL-${i}` }, path: [{ from: 'ProductionOrder', to: 'BdeConfirmation', relationship: 'FOR_ORDER', direction: 'in', proven: true }], data: { confirmation_no: `BDE-FILL-${i}`, production_order_no: order, machine_ref: `sgm-0${i % 9}`, good_qty: i % 40, actual_end_time: iso(i) } });
      for (let i = 0; entries.length < 3000; i++) entries.push({ informationObjectType: 'MaterialLot', object: { class: 'MaterialLot', sourceId: 'erp-material-lots', id: `CH-X-${i}` }, path: [], data: { material_lot_no: `CH-X-${i}`, workorder_ref: order, quantity: i % 9 } });
      return { workRecordSpecificationID: req['spec'], anchor: { type: 'ProductionOrder', id: order }, entries, counts: { entries: entries.length }, complete: true, ms: 40,
        views: { signals: { machines: ['sgm-004', 'sgm-005'].map((e) => ({ element: e, request: { element: `werk1.sgm.line-a.${e}`, from: iso(0), to: iso(5000) } })) } } };
    },
    async queryWindow() { return { groups: Array.from({ length: 900 }, (_, i) => ({ key: { production_order_no: `CO-FILL-${i}`, shift: 'FS', '@day:actual_end_time': '2026-11-17', machine_ref: `sgm-0${i % 9}` }, sums: { good_qty: { value: i }, scrap_qty: { value: 0 }, rework_qty: { value: 0 } } })), next: null, complete: true, scanned: 140_000 }; },
    async querySignals(req: Record<string, unknown>) { return { elementId: req['element'], from: req['from'], to: req['to'], complete: true, scanned: 10, signals: [], next: null }; },
    async close() {},
  };
}
async function prepared(h: H, id: string): Promise<{ max: number; message: string }> {
  await h['setClaudeContext']!(true);
  const qs = await h['compareQuestions']!() as { id: string; en: string }[];
  const q = qs.find((x) => x.id === id) ?? qs[0]!;
  let max = 0, last = Date.now();
  const stalls: string[] = [];
  const tick = setInterval(() => { const gap = Date.now() - last - 10; if (gap > 200) { stalls.push(`${gap} ms`); if (process.env['STALL_LOG']) writeFileSync(process.env['STALL_LOG'], `${Number(process.hrtime.bigint() / 1000n)} ${gap}\n`, { flag: 'a' }); } max = Math.max(max, gap); last = Date.now(); }, 10);
  const started = Date.now();
  let r: { ok: boolean; message?: string };
  try {
    r = await h['compareStart']!(q.en);
    await new Promise((ok) => setTimeout(ok, 50));
  } finally { clearInterval(tick); }
  const prog = await h['compareProgress']!() as { steps: { text: string; ms: number }[] } | undefined;
  await h['compareStop']!();
  for (let i = 0; i < 100; i++) { const st = await h['compareState']!() as { lanes?: Record<string, { status: string }> } | undefined; if (!st?.lanes || Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status))) break; await new Promise((ok) => setTimeout(ok, 100)); }
  await h['disconnect']!();
  assert.equal(r.ok, true, JSON.stringify(r));
  const steps = (prog?.steps ?? []).map((s) => `${s.text}: ${s.ms} ms`).join('; ');
  return { max, message: `question ${q.id}: longest stall ${max} ms over ${Date.now() - started} ms (stalls > 200 ms: ${stalls.join(', ') || 'none'}; steps: ${steps})` };
}

test('P1 Run both over the app own ~245 k records and ~285 k topics: the longest stall < 1 s', { timeout: 600_000 }, async (t) => {
  const { max, message } = await prepared(await setUp(false), '8d');
  t.diagnostic(message);
  assert.ok(max < 1000, message);
});

test('P2 Run both on a broker with UNSaC (work record, window sums, signals), ~245 k records and ~285 k topics: the longest stall < 1 s', { timeout: 600_000 }, async (t) => {
  const { max, message } = await prepared(await setUp(true), '8d');
  t.diagnostic(message);
  assert.ok(max < 1000, message);
});
