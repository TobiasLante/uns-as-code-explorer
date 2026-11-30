// MCP oracle 0.2.21 F9 "no partial count as a fact" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19.11.2026 ~13:50Z (relayed verbatim by opt-81): „Quellen fertig laden: Erst abfragen, wenn alles vom Broker geladen ist. Sonst springen
// die Zahlen wie 80 auf 88.“ — a record answer while the broker is still being read gave counts that grew between two calls.
//   N1 while the scan runs, a record answer (joinedRecords, follow, orderContext, recordHistory) gives no records and no counts: result
//      { loading: { streams: { done, of } } }, no claims, and the unknown "records still loading (<done> of <streams> streams …)"
//   N2 a fill with a source still loading: withLoading(answer, fillUnknowns) gives the same — { loading: { sources: [ids] } }, no claims; a
//      fill that read everything (or named a cut source "read x of y") leaves the answer as it is
//   N3 the fill waits for the scan to finish (within its budget): a scan that ends during the budget → the answer comes after it, complete
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext, withLoading } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f9-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };
type Opts = Parameters<typeof createUnsContext>[2];
const O = 'CO-2026-11-12-102839-5150';

test('N1 while scanning: no records, no counts', async () => {
  const ctx = createUnsContext(session(), REF, { loading: () => ({ state: 'scanning', done: 2, streams: 5 }), history: async () => [] } as Opts);
  for (const [name, a] of [['joinedRecords', ctx.joinedRecords('sgm-004')], ['follow', ctx.follow('erp-production-orders', 'CO-1', 1)], ['orderContext', ctx.orderContext!('CO-1')], ['recordHistory', await ctx.recordHistory('erp-job-orders', 'CO-1.10')]] as const) {
    assert.deepEqual(a.result, { loading: { streams: { done: 2, of: 5 } } }, name);
    assert.deepEqual(a.claims, [], name);
    assert.ok(a.unknown.some((u) => /records still loading/.test(u.reason) && /2 of 5 streams/.test(u.reason)), name);
  }
});

test('N2 a source still loading after the fill: no counts', () => {
  const ctx = createUnsContext(session(), REF);
  const a = ctx.joinedRecords('sgm-004');
  const late = [{ question: 'the records of erp-job-orders', reason: 'erp-job-orders is still loading from the broker (not read within 25 s) — its records may be missing from this answer; ask again in a minute' }];
  const g = withLoading(a, late);
  assert.deepEqual(g.result, { loading: { sources: ['erp-job-orders'] } });
  assert.deepEqual(g.claims, []);
  assert.ok(g.unknown.some((u) => /still loading/.test(u.reason)));
  const cut = [{ question: 'are all records of erp-material-lots read', reason: 'erp-material-lots: read 20000 of 31000 records (the newest) — older ones are not in this answer' }];
  assert.deepEqual(withLoading(a, cut).result, a.result, 'a cut source is said, the answer stays');
  assert.deepEqual(withLoading(a, []).result, a.result);
});

test('N3 the fill waits for the scan to finish', async () => {
  let state: { state: 'scanning'; done: number; streams: number } | { state: 'done' } = { state: 'scanning', done: 1, streams: 3 };
  setTimeout(() => { state = { state: 'done' }; }, 300);
  const port: FillPort = { record: async () => 1, source: async () => ({ subjects: 1, read: 1 }) };
  const ctx = createUnsContext(session(), REF, { fill: port, loading: () => state, fillBudgetMs: 2000 } as Opts);
  const t = Date.now();
  await ctx.fill!('orderContext', { order: O });
  const took = Date.now() - t;
  assert.ok(took >= 250 && took < 1500, `waited for the scan: ${took} ms`);
  assert.ok(!ctx.orderContext!(O).unknown.some((u) => /still loading/.test(u.reason)));
});
