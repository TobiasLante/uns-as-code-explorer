// MCP oracle 0.2.21 F12 "the sources loaded before the first question" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it
// pass. Found in a live Compare run on the demo broker 19.11.2026 ~14:30Z: right after connecting, the plant lane's first record questions
// answered "still loading" (F9: no counts while loading; F8: 25 s budget) and Claude gave up on the plant joins — the sources were read only
// when the first question needed them.
//   W1 warm(): every IT source of the site is asked once (port.source), in the background — it returns without waiting for slow reads
//   W2 after warm, a record question asks no source again (asked once within 120 s) and, once the reads are done, carries no "still loading"
//   W3 no fill port (a replay): warm does nothing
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
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f12-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };
type Opts = Parameters<typeof createUnsContext>[2];

test('W1 W2 warm asks every IT source once, in the background', async () => {
  const asked: string[] = [];
  const port: FillPort = { record: async () => 1, source: async (x) => { asked.push(x); await new Promise((r) => setTimeout(r, 300)); return { subjects: 1, read: 1 }; } };
  const ctx = createUnsContext(session(), REF, { fill: port, fillBudgetMs: 2000 } as Opts);
  const t = Date.now();
  await ctx.warm!();
  assert.ok(Date.now() - t < 200, 'returns at once');
  // SPEC CHANGE (opt-b3, 19.11.2026, before release): the sources are read one after another (all at once blocked the app right after the
  // scan in the README run) — wait until the background has asked them all
  for (let i = 0; i < 100 && asked.length < 5; i++) await new Promise((r) => setTimeout(r, 100));
  for (let i = 0; i < 100; i++) { const n0 = asked.length; await new Promise((r) => setTimeout(r, 400)); if (asked.length === n0) break; }
  for (const x of ['erp-segment-responses', 'erp-job-orders', 'erp-production-orders', 'sim-v5-qms-inspections', 'erp-material-lots']) assert.ok(asked.includes(x), x);
  assert.equal(new Set(asked).size, asked.length, 'each once');
  await new Promise((r) => setTimeout(r, 500));
  const n = asked.length;
  const u = await ctx.fill!('orderContext', { order: 'CO-1' });
  assert.equal(asked.length, n, 'nothing asked again');
  assert.ok(!u.some((x) => /still loading/.test(x.reason)), JSON.stringify(u));
});

test('W3 no fill port: nothing', async () => {
  await createUnsContext(session(), REF).warm!();
});
