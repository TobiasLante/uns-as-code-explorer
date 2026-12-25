// The main process stalled up to 1,147 ms during Compare (limit 1,000 ms). Once both answers are done they are checked against the work
// record in the app's main process: the core facts of the first answer and of the second were scored in one go, one right after the other, so
// with the record of a machine's breakdown (~9,000 entries) the window stood still for the sum of both.
// Here a comparison of the breakdown question on a broker with UNSaC that gives such a record, with a stand-in for claude: from the answers to
// their score, the longest stall stays under half of the time the same scoring takes in one go. The limit is measured on the same computer
// in the same run, so it says the same on a slow one. The session holds only the recorded messages: what is measured is the check, not the
// garbage collection of a large session.
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { loadModel, openRepo } from '@uns-explorer/model-git';
import { createUnsContext } from '@uns-explorer/mcp';
import { createSession } from '@uns-explorer/session';
import { factCheck } from '../src/main/export-lane.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-qa599-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Entry = { object: { id: string }; data: Record<string, unknown> };
type RunState = { lanes: Record<string, { status: string }>; claims?: unknown; claimsNote?: string; facts?: { plain: unknown; plant: unknown } };
const BR = 'fixture-core640-9bc9622';
const CONFIRMATIONS = 9000;
const LAST_ORDER = `CO-${120_000 + CONFIRMATIONS - 1}`;
const ANSWER = `The machine stands since its last confirmation BDE-${7_100_000 + CONFIRMATIONS - 1}; its last order was ${LAST_ORDER}, with 1,971 good parts and 23 scrap.`;

const t0 = Date.parse('2026-11-12T00:00:00Z');
const iso = (i: number) => new Date(t0 + i * 37_000).toISOString();
// the breakdown record of a machine as UNSaC gives it: its confirmations, each with its own numbers and times
function breakdownRecord(spec: unknown, machine: string): Record<string, unknown> {
  const path = [{ from: 'Machine', to: 'BdeConfirmation', relationship: 'ACTUAL_EQUIPMENT', direction: 'in', proven: true }];
  const entries: Entry[] = Array.from({ length: CONFIRMATIONS }, (_, i) => {
    const id = `BDE-${7_100_000 + i}`, order = `CO-${120_000 + i}`;
    return { informationObjectType: 'BdeConfirmation', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id }, path,
      data: { confirmation_no: id, production_order_no: order, job_order_no: `${order}.10`, article_ref: `_V4_${i % 500}`, machine_ref: machine, actual_start_time: iso(i), actual_end_time: iso(i + 1), updated_at: iso(i + 2),
        shift: ['FS', 'SS', 'NS'][i % 3], good_qty: i % 40, scrap_qty: i % 3, operation_no: 10, status: 'CONFIRMED' } };
  });
  return { workRecordSpecificationID: spec, anchor: { type: 'Machine', id: machine }, entries, counts: { BdeConfirmation: CONFIRMATIONS }, complete: true, ms: 40 };
}

const recorded = () => readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')
  .map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: new TextEncoder().encode(r.data), receivedAt: Date.parse(r.time) }; });

/** a broker with UNSaC: the recorded messages, and the breakdown record for the machine that is asked for (kept in `given`) */
function broker(given: { record?: Record<string, unknown> }): unknown {
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) { for (const m of recorded()) on(m); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async queryRecord(req: Record<string, unknown>) { return (given.record = breakdownRecord(req['spec'], (req['anchor'] as { id: string }).id)); },
    async queryWindow() { return { groups: [], next: null, complete: true, scanned: 0 }; },
    async querySignals(req: Record<string, unknown>) { return { elementId: req['element'], from: req['from'], to: req['to'], complete: true, scanned: 0, signals: [], next: null }; },
    async close() {},
  };
}

/** a stand-in for claude: it answers once the file `go` is there, so the preparation is over before the check starts */
function fakeClaude(go: string): string {
  const path = join(dir, 'claude');
  writeFileSync(path, `#!${process.execPath}
process.stdin.resume();
const t = setInterval(() => { if (!require('node:fs').existsSync(${JSON.stringify(go)})) return; clearInterval(t);
  process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: ${JSON.stringify(ANSWER)} }) + '\\n', () => process.exit(0)); }, 20);
`);
  chmodSync(path, 0o755);
  return path;
}

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('the score of both answers against a breakdown record of ~9,000 entries lets the app\'s window through', { timeout: 300_000 }, async (t) => {
  const m = join(dir, 'model');
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  const claudeDir = join(dir, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  mkdirSync(join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  const go = join(dir, 'go');
  const given: { record?: Record<string, unknown> } = {};
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => fakeClaude(go), spawn, workDir: join(dir, 'work') }, claudeDir, connectorFor: () => broker(given) } as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  const q = (await h['compareQuestions']!() as { id: string; en: string }[]).find((x) => x.id === 'breakdown');
  assert.ok(q !== undefined, 'the recorded messages give a breakdown question');
  const started = await h['compareStart']!(q.en);
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.ok(given.record !== undefined, 'the breakdown record was asked for');

  // the same scoring in one go, for both answers: what the window waited for (the first round only warms the code up)
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  const repo = openRepo(m);
  s.setModel(await loadModel(repo, (await repo.branch(BR))!), 'werk1');
  const ctx = createUnsContext(s, { branch: BR, commit: '9bc9622', standard: '' });
  const scoreBoth = () => [1, 2].map(() => factCheck(ANSWER, given.record!, (raw) => ctx.elementOf(raw)));
  scoreBoth();
  const from = performance.now();
  const [expected] = scoreBoth();
  const inOneGo = performance.now() - from;
  assert.deepEqual(expected!.facts, [{ label: 'its last order', expect: LAST_ORDER, hit: true }]);

  await pause(500);
  let longest = 0, last = performance.now();
  const tick = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last - 5); last = now; }, 5);
  let st: RunState | undefined;
  try {
    writeFileSync(go, '');
    for (let i = 0; i < 2000 && st?.facts === undefined && st?.claimsNote === undefined; i++) { await pause(20); st = await h['compareState']!() as RunState; }
    await pause(50);
  } finally { clearInterval(tick); }
  await h['compareStop']!();
  await h['disconnect']!();

  const message = `longest stall while both answers were scored: ${Math.round(longest)} ms; both scored in one go: ${Math.round(inOneGo)} ms`;
  t.diagnostic(message);
  assert.equal(st?.claimsNote, undefined, st?.claimsNote);
  // the score itself is the one of the scoring in one go, for both answers
  assert.deepEqual(st?.facts, { plain: expected, plant: expected });
  assert.ok(longest < inOneGo / 2, message);
});
