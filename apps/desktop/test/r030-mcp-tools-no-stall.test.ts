// 0.3.0 (QA journey on v0.3.0-rc3, live demo broker ~178 k topics, ~255 k messages, 5.7 M index pointers: one main-process stall of 1,541 ms
// while question 5 — "Machine sgm-01 has stopped (status IDLE). Diagnose it: last signals, the running order, its limits" — was answered;
// the plant lane called the Explorer's MCP tools, served from the app's main process: work_record, machine_signals, active_limits): the
// tools as a lane calls them, one after another, on a broker with the plant's ~245 k records and ~40 k signal topics, the machine named by
// its ERP name sgm-01 (the model's sgm-001). The longest stall of the app during each call stays well under the QA limit of 1 s (T1), and
// none of them goes over every topic or every record of the hub — the machine's topics and the order's records are looked up (T2).
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { loadModel, openRepo } from '@uns-explorer/model-git';
import { createUnsContext } from '@uns-explorer/mcp';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { iso, plant } from './r030-plant-data.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-r030-tools-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
const SIGNALS = ['Act_Status_Phase', 'Act_Time_LastShot', 'Act_Amount_Shot', 'Act_Amount_MouldShots', 'Act_Amount_LifeTimeGood', 'Act_Amount_LifeTime', 'Act_Prog_Name', 'Act_Tool_Id'];

// a breakdown record of the machine as UNSaC gives it: ~2,500 entries (its confirmations, orders, job orders, inspection lots)
function workRecord(spec: unknown): Record<string, unknown> {
  const p = (to: string, relationship: string) => [{ from: 'Machine', to, relationship, direction: 'in', proven: true }];
  const entries: unknown[] = [{ informationObjectType: 'Equipment', object: { class: 'InjectionMoldingMachine', sourceId: 'model', id: 'sgm-001' }, anchor: true, data: { id: 'sgm-001' } }];
  for (let i = 0; i < 1500; i++) entries.push({ informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `BDE-FILL-${i * 9 + 1}` }, path: p('BdeConfirmation', 'ACTUAL_EQUIPMENT'), data: { confirmation_no: `BDE-FILL-${i * 9 + 1}`, production_order_no: `CO-FILL-${(i * 9 + 1) % 3000}`, machine_ref: 'sgm-01', good_qty: i % 40, scrap_qty: i % 3, actual_end_time: iso(i) } });
  for (let i = 0; i < 300; i++) entries.push({ informationObjectType: 'ProductionOrder', object: { class: 'ProductionOrder', sourceId: 'erp-production-orders', id: `CO-FILL-${i * 9 + 1}` }, path: p('ProductionOrder', 'REQUIRES_EQUIPMENT'), data: { production_order_no: `CO-FILL-${i * 9 + 1}`, machine_ref: 'sgm-01', status: 'Running' } });
  for (let i = 0; i < 700; i++) entries.push({ informationObjectType: 'InspectionLot', object: { class: 'InspectionLot', sourceId: 'sim-v5-qms-inspections', id: `QL-FILL-${i * 9 + 1}` }, path: p('InspectionLot', 'ACTUAL_EQUIPMENT'), data: { lot_no: `QL-FILL-${i * 9 + 1}`, machine_ref: 'sgm-01', decision: 'ACCEPT' } });
  return { workRecordSpecificationID: spec, anchor: { type: 'Machine', id: 'sgm-001' }, entries, counts: { entries: entries.length }, complete: true, ms: 40,
    views: { signals: { machines: [{ element: 'sgm-001', request: { element: 'werk1.sgm.line-a.sgm-001', from: iso(0), to: iso(5000) } }] } } };
}

const enc = new TextEncoder();
type Msg = { topic: string; payload: Uint8Array; receivedAt: number };
function messages(recorded: { topic: string; payload: string; receivedAt: number }[], on: (m: Msg) => void): void {
  for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  for (const x of plant()) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  // the machine's own signals (sgm-001 on the broker, sgm-01 in the ERP)
  for (let k = 0; k < 50; k++) for (const s of SIGNALS) on({ topic: `factory.werk1.sgm.line-a.sgm-001.InjectionMoldingMachine.event.${s}`, payload: enc.encode(JSON.stringify({ value: s === 'Act_Status_Phase' ? 'IDLE' : k, timestamp: iso(k) })), receivedAt: Date.parse(iso(k)) });
}
function signalsOf(req: Record<string, unknown>): Record<string, unknown> {
  return { elementId: req['element'], element: 'werk1.sgm.line-a.sgm-001', from: req['from'], to: req['to'], complete: true, scanned: 4000, next: null,
    signals: SIGNALS.map((s) => (s === 'Act_Status_Phase' ? { attribute: s, kind: 'state', topic: `factory.werk1.sgm.line-a.sgm-001.InjectionMoldingMachine.event.${s}`, stretches: [{ value: 'RUNNING', from: iso(0), to: iso(4000) }, { value: 'IDLE', from: iso(4000), to: iso(5000) }] }
      : { attribute: s, kind: 'numeric', topic: `factory.werk1.sgm.line-a.sgm-001.InjectionMoldingMachine.event.${s}`, numeric: { count: 500, min: 0, max: 49, avg: 24.5, first: { value: 0, at: iso(0) }, last: { value: 49, at: iso(4000) } } })) };
}

function broker(recorded: { topic: string; payload: string; receivedAt: number }[]): unknown {
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) { messages(recorded, on); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async historyOf(subject: string) { return recorded.filter((x) => x.topic === subject).map((x) => ({ payload: enc.encode(x.payload), receivedAt: x.receivedAt })); },
    async queryRecord(req: Record<string, unknown>) { return workRecord(req['spec']); },
    async queryWindow() { return { groups: [], next: null, complete: true, scanned: 0 }; },
    async querySignals(req: Record<string, unknown>) { return signalsOf(req); },
    async close() {},
  };
}

function modelDir(): string {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  return m;
}
const recording = () => readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time) }; });

async function setUp(): Promise<H> {
  const m = modelDir();
  const recorded = recording();
  const { createHandlers } = await import('../src/main/handlers.ts');
  const env: Record<string, unknown> = { appVersion: 't', mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 }, connectorFor: () => broker(recorded) };
  const h = createHandlers(env as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  const c = await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' });
  assert.equal(c.ok, true, JSON.stringify(c));
  return h;
}

// the calls of the plant lane for question 5, in its order
const FROM = iso(0), TO = iso(5000);
const CALLS: [string, Record<string, unknown>][] = [
  ['work_record', { spec: 'breakdown', anchorType: 'Machine', anchor: 'sgm-01', from: FROM, to: TO }],
  ['work_record', { spec: 'breakdown', anchorType: 'Machine', anchor: 'sgm-01', from: FROM, to: TO, type: 'BdeConfirmation', limit: 500 }],
  ['machine_signals', { element: 'sgm-01' }],
  ['machine_signals', { element: 'sgm-01', match: 'Status' }],
  ['machine_signals', { element: 'sgm-01', from: FROM, to: TO }],
  ['machine_signals', { element: 'sgm-01', at: TO }],
  ['active_limits', { element: 'sgm-01' }],
  ['active_limits', { element: 'sgm-01', article: '_V4_1' }],
  ['active_limits', { element: 'sgm-01', article: '_V4_1', at: TO }],
  ['order_context', { order: 'CO-FILL-1' }],
];

test('T1 the MCP tools of a breakdown question (work_record, machine_signals, active_limits), called one after another for sgm-01 on a broker with ~245 k records: no stall near 1 s', { timeout: 600_000 }, async (t) => {
  const h = await setUp();
  await h['setClaudeContext']!(true);
  // as after the preparation of a comparison: the index's lists made ahead (the gaps make them, warmFollow)
  await h['mcpTry']!('model_gaps', {});
  const rows: string[] = [];
  let worst = 0;
  // the lane's calls, then the same again back to back (a second question on the same machine)
  for (const round of ['first', 'again'] as const) {
    for (const [tool, args] of CALLS) {
      let max = 0, last = Date.now();
      const tick = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
      const t0 = Date.now();
      let r: { error?: string };
      try { r = await h['mcpTry']!(tool, args) as { error?: string }; await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
      assert.equal(r.error, undefined, `${tool}: ${r.error}`);
      rows.push(`${round} ${tool} ${JSON.stringify(args)}: ${Date.now() - t0} ms, longest stall ${max} ms`);
      worst = Math.max(worst, max);
    }
  }
  t.diagnostic(rows.join('\n'));
  await h['disconnect']!();
  assert.ok(worst < 300, rows.join('\n'));
});

// the session as the tools see it, counting every walk over all topics (topics()) and over all records (records().all())
function counting(s: Session): { session: Session; walks: { topics: number; records: number } } {
  const walks = { topics: 0, records: 0 };
  const bind = <T extends object>(o: T, k: string | symbol) => { const v = (o as Record<string | symbol, unknown>)[k]; return typeof v === 'function' ? v.bind(o) : v; };
  const session = new Proxy(s, {
    get(target, k) {
      if (k === 'topics') return () => { walks.topics++; return target.topics(); };
      if (k === 'records') return () => { const idx = target.records(); return idx === undefined ? undefined : new Proxy(idx, { get(i, kk) { return kk === 'all' ? () => { walks.records++; return i.all(); } : bind(i, kk); } }); };
      return bind(target, k);
    },
  });
  return { session, walks };
}

test('T2 machine_signals, active_limits, work_record and order_context look the machine\'s topics and the order\'s records up — none goes over every topic or record of the hub', { timeout: 600_000 }, async () => {
  const m = modelDir();
  const model = await loadModel(openRepo(m), (await openRepo(m).branch(BR))!);
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  messages(recording(), (x) => s.ingest(x));
  const { session, walks } = counting(s);
  const ctx = createUnsContext(session, { branch: BR, commit: 'x', standard: '' }, {
    record: async (req: Record<string, unknown>) => workRecord(req['spec']),
    signals: async (req: Record<string, unknown>) => signalsOf(req),
    window: async (req: Record<string, unknown>) => ({ class: req['class'], groups: [{ key: {}, count: 1 }], complete: true, next: null }),
  } as Parameters<typeof createUnsContext>[2]);
  const sig = await ctx.machineSignals!('sgm-01');
  // the same signals as every topic of the hub gone over gives (the attributes of sgm-001's profile among the signals it sends)
  const expected = s.topics().flatMap((x) => { const r = x.resolution; return r?.kind === 'property' && r.previous === undefined && r.instance.id === 'sgm-001' ? [r.property.name] : r?.kind === 'moved' && r.instance.id === 'sgm-001' ? [r.attribute] : []; }).sort();
  assert.ok(expected.length >= 4 && expected.includes('Act_Status_Phase'), JSON.stringify(expected));
  assert.deepEqual(sig.result?.signals.map((x) => x.attribute), expected, JSON.stringify(sig.unknown));
  assert.equal(sig.result?.signals.find((x) => x.attribute === 'Act_Status_Phase')?.value, 'IDLE');
  assert.equal((await ctx.machineSignals!('sgm-01', { match: 'Status' })).result?.signals.length, 1);
  assert.equal(walks.topics, 0, 'machine_signals went over every topic of the hub');
  assert.ok(ctx.activeLimits('sgm-01').result !== undefined);
  assert.ok((await ctx.workRecord!({ spec: 'breakdown', anchor: { type: 'Machine', id: 'sgm-01' }, from: FROM, to: TO })).result !== undefined);
  const oc = ctx.orderContext!('CO-FILL-1');
  assert.equal(oc.result?.order?.id, 'CO-FILL-1', JSON.stringify(oc.unknown));
  const bde = oc.result?.responses?.find((x) => x.label === 'BdeConfirmation');
  assert.equal(bde?.count, 40, JSON.stringify(oc.result?.responses));
  // the window counts 1 per class: no class read short
  assert.deepEqual(await ctx.countCheck!('CO-FILL-1'), []);
  assert.deepEqual(walks, { topics: 0, records: 0 }, 'a tool went over every topic or every record of the hub');
});
