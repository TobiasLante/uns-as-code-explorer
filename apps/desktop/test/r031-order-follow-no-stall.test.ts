// K1 night 2 (QA journey of fix/030-k1-night1-stall @ 690ef3a on the live demo broker, 02.12.2026: "the main process stalls up to 1899 ms
// during Compare", 1146 ms while the 8D report's plant lane ran): own profile on the build host (PROBE_Q=0,4, 969 ms): order_context follows
// the order two levels deep (followRecord → linksOf for every job order, lot, inspection lot and confirmation of the order) in one
// synchronous pass. The live order had 789 lots and thousands of confirmations; the synthetic plant's orders have ~60 records each, so the
// earlier tests (r031-order-context-fill-no-stall F1) never saw the walk.
// O1: order_context through the MCP host on an order of that size: the app's longest stall stays under 100 ms (the QA pod is ~3x slower,
//     its limit is 1000 ms). The same order followed in one go stalls far longer — the test measures the walk, not an empty call.
// O2: the stepped follow answers exactly as the follow in one go (order_context and follow).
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
import { warmFollow } from '@uns-explorer/views';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';
import { iso, plant } from './r030-plant-data.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-r031-of-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
const enc = new TextEncoder();
const BIG = 'CO-BIG-1';

const rec = (entity: string, source: string, id: string, data: Record<string, unknown>, i: number) => ({
  topic: `business.factory.werk1.${entity}.${source}.created.${id}`, receivedAt: Date.parse('2026-11-17T00:00:00Z') + i * 700,
  payload: JSON.stringify({ data, delivery: 'transactional', entity, eventType: 'created', id, profileRef: `SMProfile-${entity}`, timestamp: iso(i) }),
});
// one order of the size the live 8D order had: its job orders, ~800 lots, ~800 inspection lots and 6,000 confirmations
function* bigOrder(): Generator<{ topic: string; payload: string; receivedAt: number }> {
  yield rec('ProductionOrder', 'erp-production-orders', BIG, { production_order_no: BIG, article_ref: '_V4_1', machine_ref: 'sgm-04', qty_planned: 100_000, status: 'Running' }, 1);
  for (let j = 0; j < 9; j++) yield rec('JobOrder', 'erp-job-orders', `JO-BIG-${j}`, { job_order_no: `JO-BIG-${j}`, workorder_ref: BIG, machine_ref: `sgm-0${4 + (j % 3)}`, start_planned: iso(j), status: 'Running' }, j);
  for (let i = 0; i < 6000; i++) yield rec('BdeConfirmation', 'erp-bde-confirmations', `BDE-BIG-${i}`, { confirmation_no: `BDE-BIG-${i}`, production_order_no: BIG, article_ref: '_V4_1', machine_no: `sgm-0${4 + (i % 3)}`, good_qty: 10, scrap_qty: i % 7 === 0 ? 1 : 0, actual_end_time: iso(i) }, i);
  for (let i = 0; i < 800; i++) yield rec('MaterialLot', 'erp-material-lots', `CH-BIG-${i}`, { material_lot_no: `CH-BIG-${i}`, workorder_ref: BIG, job_order_ref: `${BIG}.${10 * (i % 9)}`, article_ref: '_V4_1' }, i);
  for (let i = 0; i < 800; i++) yield rec('InspectionLot', 'sim-v5-qms-inspections', `QL-BIG-${i}`, { lot_no: `QL-BIG-${i}`, order_ref: BIG, material_lot_ref: `CH-BIG-${i}`, machine_ref: `sgm-0${4 + (i % 3)}`, usage_decision: i % 9 === 0 ? 'REJECT' : 'ACCEPT' }, i);
}
const recording = () => readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time) }; });
const all = function* () { yield* recording(); yield* plant(); yield* bigOrder(); };

function modelDir(): string {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  return m;
}
// the longest gap of the event loop while fn runs
async function longestStall(fn: () => Promise<unknown>): Promise<number> {
  let max = 0, last = Date.now();
  const tick = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
  try { await fn(); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
  return max;
}

test('O1 order_context of an order with 6,000 confirmations and 800 lots: the app\'s longest stall stays under 100 ms', { timeout: 600_000 }, async (t) => {
  const recorded = [...all()];
  const broker = {
    kind: 'nats', async connect() {},
    async subscribeAll(on: (m: unknown) => void) { for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt }); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async historyOf() { return []; }, async queryWindow() { return { groups: [], next: null, complete: true, scanned: 0 }; }, async close() {},
  };
  const { createHandlers } = await import('../src/main/handlers.ts');
  const env: Record<string, unknown> = { appVersion: 't', mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 }, connectorFor: () => broker };
  const h = createHandlers(env as never) as unknown as H;
  const m = modelDir();
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  await h['setClaudeContext']!(true);
  await h['mcpTry']!('model_gaps', {});
  let r: { error?: string; result?: { responses?: unknown[] } } = {};
  const stall = await longestStall(async () => { r = await h['mcpTry']!('order_context', { order: BIG }) as typeof r; });
  assert.equal(r.error, undefined, String(r.error));
  // the follow in one go on the same records, for the size of the walk
  const model = await loadModel(openRepo(m), (await openRepo(m).branch(BR))!);
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const x of recorded) s.ingest({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  await warmFollow(s);
  const ctx = createUnsContext(s, { branch: BR, commit: 'x', standard: '' }, {});
  const t0 = performance.now();
  const one = ctx.orderContext!(BIG);
  const inOneGo = Math.round(performance.now() - t0);
  t.diagnostic(`order_context ${BIG}: longest stall ${stall} ms; the same follow in one go ${inOneGo} ms`);
  await h['disconnect']!();
  assert.ok(one.result !== undefined, JSON.stringify(one.unknown));
  assert.ok(inOneGo > 200, `the order's follow in one go took only ${inOneGo} ms — the test no longer measures a long walk`);
  assert.ok(stall < 100, `order_context held the app ${stall} ms (the follow in one go: ${inOneGo} ms)`);
});

test('O2 the stepped follow answers exactly as the follow in one go — order_context and follow', { timeout: 600_000 }, async () => {
  const model = await loadModel(openRepo(modelDir()), (await openRepo(modelDir()).branch(BR))!);
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const x of all()) s.ingest({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  const ctx = createUnsContext(s, { branch: BR, commit: 'x', standard: '' }, {});
  for (const order of [BIG, 'CO-FILL-1', 'CO-NONE']) assert.deepEqual(await ctx.orderContextAsync!(order), ctx.orderContext!(order), order);
  for (const [sid, id, depth] of [['erp-production-orders', BIG, 2], ['', 'CO-FILL-10', 1], ['erp-material-lots', 'CH-BIG-3', 3]] as const)
    assert.deepEqual(await ctx.followAsync!(sid, id, depth), ctx.follow(sid, id, depth), `${sid}/${id}`);
});
