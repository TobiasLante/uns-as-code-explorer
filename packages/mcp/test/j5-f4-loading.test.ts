// MCP oracle 0.7.2-j F4 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Live demo on the public broker (18.11.): the first joined_records right after the start came back EMPTY while the server was still scanning the
// broker ("the records fill in while the broker is scanned"); minutes later the same question gave 72 + 13 records. An agent reads empty as
// "nothing there". Every answer that needs records says, while the scan runs, that the records are still loading:
//   L1 createUnsContext(session, ref, { loading }) — loading() → { state: 'scanning', done, streams } | { state: 'done' } | undefined (no broker)
//   L2 while scanning: joinedRecords, follow, orderContext, recordHistory carry an unknown whose reason says "records still loading" with
//      "<done> of <streams> streams" — the result itself stays as it is (what is there so far)
//   L3 done or no loading port (replay): no such unknown
//   L4 answers that need no records (resolveName, getElement, activeLimits, checkEdge): never this unknown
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
import { createUnsContext } from '../src/index.ts';
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f4-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };
const loadingUnknown = (u: { question: string; reason: string }[]) => u.some((x) => /records still loading/i.test(x.reason) && /2 of 5 streams/.test(x.reason));
type Opts = Parameters<typeof createUnsContext>[2];

test('L2 while scanning: every record answer says the records are still loading', async () => {
  const ctx = createUnsContext(session(), REF, { loading: () => ({ state: 'scanning', done: 2, streams: 5 }), history: async () => [] } as Opts);
  assert.ok(loadingUnknown(ctx.joinedRecords('sgm-004').unknown), 'joinedRecords');
  assert.ok(loadingUnknown(ctx.follow('erp-production-orders', 'CO-1', 1).unknown), 'follow');
  assert.ok(loadingUnknown(ctx.orderContext!('CO-1').unknown), 'orderContext');
  assert.ok(loadingUnknown((await ctx.recordHistory('erp-job-orders', 'CO-1.10')).unknown), 'recordHistory');
});

test('L3 done or no loading port: no loading unknown', () => {
  for (const o of [{ loading: () => ({ state: 'done' }) }, { loading: () => undefined }, {}]) {
    const ctx = createUnsContext(session(), REF, o as Opts);
    assert.ok(!ctx.joinedRecords('sgm-004').unknown.some((x) => /still loading/i.test(x.reason)));
  }
});

test('L4 answers without records never carry it', () => {
  const ctx = createUnsContext(session(), REF, { loading: () => ({ state: 'scanning', done: 2, streams: 5 }) } as Opts);
  for (const a of [ctx.resolveName('sgm-04'), ctx.getElement('sgm-004'), ctx.activeLimits('sgm-08', { article: '_V4_14-0204-004' }), ctx.checkEdge('Machine', 'PART_OF', 'WorkCenter')])
    assert.ok(!a.unknown.some((x) => /still loading/i.test(x.reason)));
});
