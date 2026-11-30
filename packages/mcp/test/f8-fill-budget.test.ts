// MCP oracle 0.2.21 F8 "a record answer within the client's time" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Live run on the demo laptop 19.11.2026 (Compare, plant lane, 200 k topics): order_context and context_block answered
// "MCP error -32001: Request timed out" — Claude Code gives an MCP request 60 s. Found: the fill reads each joined source whole, one after the
// other, each up to READ_NEWEST_MS (60 s) — order_context joins four sources, so the fill alone may take minutes.
//   B1 a time budget: fill answers within fillBudgetMs (option of createUnsContext) even when a source read takes longer; every source is
//      asked at the start (none waits for another)
//   B2 a source not read within the budget is an unknown naming it ("still loading" … "ask again"); a source read in time is none
//   B3 the read goes on: once it has finished, the same question within 120 s answers without that unknown and asks nothing again
//   B4 the default budget leaves the client room: FILL_BUDGET_MS ≤ 40 s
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
import { createUnsContext, FILL_BUDGET_MS } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f8-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };
const O = 'CO-2026-11-12-102839-5150';
const SLOW = 'erp-job-orders';

function slowPort(slowMs: number) {
  const asked: { sourceId: string; at: number }[] = [];
  const t0 = Date.now();
  const port: FillPort = {
    record: async () => 1,
    source: async (sourceId) => {
      asked.push({ sourceId, at: Date.now() - t0 });
      await new Promise((r) => setTimeout(r, sourceId === SLOW ? slowMs : 50));
      return { subjects: 5, read: 5 };
    },
  };
  return { port, asked };
}

test('B1 B2 an answer within the budget, the slow source named', async () => {
  const s = slowPort(1500);
  const ctx = createUnsContext(session(), REF, { fill: s.port, fillBudgetMs: 300 });
  const t = Date.now();
  const u = await ctx.fill!('orderContext', { order: O });
  const took = Date.now() - t;
  assert.ok(took < 800, `answered after ${took} ms`);
  assert.ok(s.asked.length >= 4 && s.asked.every((x) => x.at < 100), `every source asked at the start: ${JSON.stringify(s.asked)}`);
  const slow = u.filter((x) => (x.question + x.reason).includes(SLOW));
  assert.equal(slow.length, 1, JSON.stringify(u));
  assert.match(slow[0]!.reason, /still loading/i);
  assert.match(slow[0]!.reason, /ask again/i);
  assert.equal(u.length, 1, 'the sources read in time are no unknown: ' + JSON.stringify(u));
});

test('B3 the read goes on; asked again, the answer is complete', async () => {
  const s = slowPort(400);
  const ctx = createUnsContext(session(), REF, { fill: s.port, fillBudgetMs: 150 });
  const first = await ctx.fill!('orderContext', { order: O });
  assert.ok(first.some((x) => (x.question + x.reason).includes(SLOW)));
  const n = s.asked.length;
  await new Promise((r) => setTimeout(r, 600));
  const second = await ctx.fill!('orderContext', { order: O });
  assert.deepEqual(second, []);
  assert.equal(s.asked.length, n, 'nothing asked again');
});

test('B4 the default budget leaves the client room', () => {
  assert.ok(typeof FILL_BUDGET_MS === 'number' && FILL_BUDGET_MS >= 5000 && FILL_BUDGET_MS <= 40000, String(FILL_BUDGET_MS));
});
