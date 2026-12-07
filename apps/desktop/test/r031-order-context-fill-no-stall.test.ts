// 0.3.1 (K1 night 1, QA journey of feat/030 0be315d on the live demo broker, 02.12.2026: "the main process stalled for 1026 ms during a Compare
// run" while question 0 — the 8D report of an order — prepared and its plant lane called order_context): with the broker's pointer index the
// tool reads the order by its key and then looks for the order's records that other records reference — a filter over EVERY record of the
// session (~250 k) in one synchronous pass (own profile on the demo broker: 275 ms on the build host, the QA pod is ~3-4x slower).
// F1: order_context on a broker WITH the index, ~245 k records: the longest stall of the app during the call stays under 300 ms, as for the
// other tools (r030-mcp-tools-no-stall T1). F2: the same records are read by their index as before (the second level is not lost).
// F3/F4: the fill of order_context, order_context and plan_check never go over every record of the session (records().all()) — it reads the referenced classes' records only,
// and the second level asks the index for the same records, in the same order, as the filter over every record did.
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
const dir = mkdtempSync(join(tmpdir(), 'ux-r031-oc-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
const enc = new TextEncoder();
const recording = () => readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time) }; });

// a broker with the pointer index: every index read names one pointer (the subjects read count), the plant's ~245 k records at the subscribe
function broker(recorded: { topic: string; payload: string; receivedAt: number }[], reads: string[]): unknown {
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) {
      for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
      for (const x of plant()) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
    },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async historyOf() { return []; },
    async readIndex(filter: string) { reads.push(filter); return [{ subject: `pointer.${reads.length}` }]; },
    async readLast(subjects: string[]) { return subjects.length; },
    async queryWindow() { return { groups: [], next: null, complete: true, scanned: 0 }; },
    async close() {},
  };
}

async function setUp(reads: string[]): Promise<H> {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  const recorded = recording();
  const { createHandlers } = await import('../src/main/handlers.ts');
  const env: Record<string, unknown> = { appVersion: 't', mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 }, connectorFor: () => broker(recorded, reads) };
  const h = createHandlers(env as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  const c = await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' });
  assert.equal(c.ok, true, JSON.stringify(c));
  return h;
}

test('F1/F2 order_context on a broker with the pointer index and ~245 k records: no stall near 1 s, the order\'s referenced records read by their index', { timeout: 600_000 }, async (t) => {
  const reads: string[] = [];
  const h = await setUp(reads);
  await h['setClaudeContext']!(true);
  await h['mcpTry']!('model_gaps', {});
  const rows: string[] = [];
  let worst = 0;
  for (const order of ['CO-FILL-1', 'CO-FILL-10', 'CO-FILL-1000']) {
    const before = reads.length;
    let max = 0, last = Date.now();
    const tick = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
    const t0 = Date.now();
    let r: { error?: string };
    try { r = await h['mcpTry']!('order_context', { order }) as { error?: string }; await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
    assert.equal(r.error, undefined, `order_context ${order}: ${r.error}`);
    const second = reads.slice(before).filter((f) => !f.startsWith('index.ProductionOrder.'));
    rows.push(`order_context ${order}: ${Date.now() - t0} ms, longest stall ${max} ms, index reads ${reads.length - before} (second level ${second.length})`);
    // F2: the second level is read (the order's confirmations and steps by their own key)
    assert.ok(second.length > 0, `order_context ${order}: no record of the order read by its index — ${JSON.stringify(reads.slice(before))}`);
    worst = Math.max(worst, max);
  }
  t.diagnostic(rows.join('\n'));
  await h['disconnect']!();
  assert.ok(worst < 300, rows.join('\n'));
});

// the session as the tools see it, counting every walk over all records (records().all())
function counting(s: Session): { session: Session; walks: { records: number } } {
  const walks = { records: 0 };
  const bind = <T extends object>(o: T, k: string | symbol) => { const v = (o as Record<string | symbol, unknown>)[k]; return typeof v === 'function' ? v.bind(o) : v; };
  const session = new Proxy(s, {
    get(target, k) {
      if (k === 'records') return () => { const idx = target.records(); return idx === undefined ? undefined : new Proxy(idx, { get(i, kk) { return kk === 'all' ? () => { walks.records++; return i.all(); } : bind(i, kk); } }); };
      return bind(target, k);
    },
  });
  return { session, walks };
}

test('F3 the fill of order_context reads the referenced classes only — no walk over every record, the same second level as the filter over all', { timeout: 600_000 }, async () => {
  const m = mkdtempSync(join(dir, 'model3-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  const model = await loadModel(openRepo(m), (await openRepo(m).branch(BR))!);
  const reads: string[] = [];
  const connector = { async readIndex(f: string) { reads.push(f); return [{ subject: `pointer.${reads.length}` }]; }, async readLast(x: string[]) { return x.length; } } as unknown as Connector;
  const s = createSession({ connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const x of recording()) s.ingest({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  for (const x of plant()) s.ingest({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt });
  const { session, walks } = counting(s);
  const fill = { record: async () => 1, source: async () => ({ read: 1, subjects: 1 }), indexed: (n: string, v: string) => s.loadIndexed(n, v) };
  const ctx = createUnsContext(session, { branch: BR, commit: 'x', standard: '' }, { fill } as Parameters<typeof createUnsContext>[2]);
  // the second level the filter over every record gives (the same rule, written out here): records of a referenced class that name the order
  const idx = s.records()!;
  for (const order of ['CO-FILL-1', 'CO-FILL-10']) {
    reads.length = 0;
    await ctx.fill!('orderContext', { order });
    const second = reads.filter((f) => !f.startsWith('index.ProductionOrder.'));
    assert.ok(second.length > 0, `${order}: no second level read`);
    assert.equal(walks.records, 0, `${order}: order_context went over every record of the session (records().all())`);
    // the same index reads in the same order as the filter over every record (the index without ofSources takes that way)
    const oldWay = new Proxy(s, { get(target, k) { if (k === 'records') return () => { const i = target.records()!; return new Proxy(i, { get(o, kk) { if (kk === 'ofSources') return undefined; const v = (o as unknown as Record<string | symbol, unknown>)[kk]; return typeof v === 'function' ? v.bind(o) : v; } }); }; const v = (target as unknown as Record<string | symbol, unknown>)[k]; return typeof v === 'function' ? v.bind(target) : v; } });
    const ctxOld = createUnsContext(oldWay as Session, { branch: BR, commit: 'x', standard: '' }, { fill } as Parameters<typeof createUnsContext>[2]);
    const mine = [...reads];
    reads.length = 0;
    await ctxOld.fill!('orderContext', { order });
    assert.deepEqual(mine, reads, `${order}: the second level differs from the filter over every record`);
    // F4: order_context's and plan_check's own answers: the same as over every record, and no walk over every record
    walks.records = 0;
    const oc = ctx.orderContext!(order), pc = ctx.planCheck!(order);
    assert.equal(walks.records, 0, `${order}: order_context or plan_check went over every record of the session`);
    assert.deepEqual(oc, ctxOld.orderContext!(order), `${order}: order_context answers differently`);
    assert.deepEqual(pc, ctxOld.planCheck!(order), `${order}: plan_check answers differently`);
    assert.ok((pc.result?.steps?.length ?? 0) > 0 || pc.unknown.length > 0, `${order}: plan_check gave nothing`);
  }
  void idx;
});
void iso;
