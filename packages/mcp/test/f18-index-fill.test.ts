// MCP oracle 0.2.21 F18 "the fill by the pointer index" (opt-b3, 20.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19./20.11.2026: „Das 20.000-Limit beim Laden … oberste Priorität“ · index „will ich“.
//   X1 orderContext with an index: the order by its key in the index (ProductionOrder, its number), then the records of the order that other
//      records reference (second level, e.g. a confirmation → its inspection lots); no source read whole
//   X2 joinedRecords with an index: the machine under each of its names (id, code, ERP names) for its class chain (e.g. Machine)
//   X3 no index on the broker (indexed → undefined): the window path as before (sources read)
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const REF: ModelRef = { branch: BR, commit: '9bc9622', standard: '7.4.0' };
const O = 'CO-2026-11-07-022600-3200';
let dir = '';
let model: Model;
let lines: { subject: string; time: string; data: string }[] = [];
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f18-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch(BR))!);
  lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
});
after(() => rmSync(dir, { recursive: true, force: true }));
type Opts = Parameters<typeof createUnsContext>[2];
function setup(hasIndex: boolean) {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  const indexed: string[] = [], sources: string[] = [];
  const port: FillPort = {
    record: async () => 1,
    source: async (x) => { sources.push(x); return { subjects: 1, read: 1 }; },
    indexed: async (node, value) => { indexed.push(`${node}:${value}`); return hasIndex ? { pointers: 1, read: 1 } : undefined; },
  };
  return { ctx: createUnsContext(s, REF, { fill: port, fillBudgetMs: 3000 } as Opts), indexed, sources };
}

test('X1 the order by the index, then its referenced records; no source whole', async () => {
  const { ctx, indexed, sources } = setup(true);
  await ctx.fill!('orderContext', { order: O });
  assert.ok(indexed.includes(`ProductionOrder:${O}`), indexed.slice(0, 5).join(' '));
  assert.ok(indexed.some((x) => x.startsWith('SegmentResponse:')), 'the second level: a confirmation of the order ' + indexed.slice(0, 8).join(' '));
  assert.deepEqual(sources, []);
});

test('X2 the machine under its names', async () => {
  const { ctx, indexed, sources } = setup(true);
  await ctx.fill!('joinedRecords', { element: 'sgm-06' });
  assert.ok(indexed.some((x) => /^Machine:sgm-0?0?6$/.test(x)) && indexed.some((x) => x === 'Machine:sgm-06'), indexed.join(' '));
  assert.deepEqual(sources, []);
});

test('X3 no index: the window path', async () => {
  const { ctx, sources } = setup(false);
  await ctx.fill!('orderContext', { order: O });
  assert.ok(sources.length > 0);
});

// X4 (run 3, 20.11.2026: order_context „timed out" in the morning report — the index path had no budget): a slow index read answers within
// the fill's budget, naming what is still loading; the read goes on
test('X4 the index path within the budget', async () => {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  const port: FillPort = { record: async () => 1, source: async () => ({ subjects: 1, read: 1 }), indexed: async () => { await new Promise((r) => setTimeout(r, 2000)); return { pointers: 1, read: 1 }; } };
  const ctx = createUnsContext(s, REF, { fill: port, fillBudgetMs: 300 } as Opts);
  const t = Date.now();
  const u = await ctx.fill!('orderContext', { order: O });
  assert.ok(Date.now() - t < 1000, `answered after ${Date.now() - t} ms`);
  assert.ok(u.some((x) => /still loading/.test(x.reason)), JSON.stringify(u));
});

// X5 the index still loading counts as loading (F9): the server's answer gives no counts
test('X5 index still loading: no counts', async () => {
  const { withLoading } = await import('../src/index.ts');
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const r of lines) s.ingest({ topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) });
  const port: FillPort = { record: async () => 1, source: async () => ({ subjects: 1, read: 1 }), indexed: async () => { await new Promise((r) => setTimeout(r, 2000)); return { pointers: 1, read: 1 }; } };
  const ctx = createUnsContext(s, REF, { fill: port, fillBudgetMs: 300 } as Opts);
  const u = await ctx.fill!('orderContext', { order: O });
  const a = withLoading(ctx.orderContext!(O), u);
  assert.deepEqual(a.claims, []);
  assert.ok(a.result !== undefined && 'loading' in (a.result as object), JSON.stringify(a.result).slice(0, 200));
});
