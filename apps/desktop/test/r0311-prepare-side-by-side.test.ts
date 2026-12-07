// 0.3.1 (QA review on fix/030-031-review 2a2a457, live demo broker with a busy hub): "Prepared in 309 s / 320 s / 302 s". The preparation
// waited on UNSaC twice, one after the other: the work record (up to 125 s) and then the bridge's window sums (up to 125 s). The bridge
// needs only the records loaded for the question, not the work record. Written BEFORE the code; never edit it to make it pass.
//   P1 a broker whose UNSaC takes 3 s for the work record and 3 s for each window query: the preparation takes about the longer of the
//      two waits, not their sum (under 5.5 s, where one after the other is over 6 s)
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-r0311-side-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const BR = 'fixture-core640-9bc9622';
const WAIT_MS = 3000;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

function fakeClaude(): string {
  const path = join(dir, 'claude');
  writeFileSync(path, `#!${process.execPath}
process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: 'ok' }) + '\\n'); });
`);
  chmodSync(path, 0o755);
  return path;
}

test('P1 the work record and the window sums are waited for side by side', { timeout: 300_000 }, async (t) => {
  const m = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', m]);
  execFileSync('git', ['-C', m, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', m, 'checkout', '-q', BR]);
  const claudeDir = join(dir, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  writeFileSync(join(claudeDir, 'unsac-context', 'references', 'a.md'), 'a\n');
  mkdirSync(join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  writeFileSync(join(claudeDir, 'claude-for-manufacturing', 'README.md'), 'engine\n');
  const recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => { const r = JSON.parse(l) as { subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time) }; });
  const enc = new TextEncoder();
  let windows = 0, records = 0;
  const broker = {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) { for (const x of recorded) on({ topic: x.topic, payload: enc.encode(x.payload), receivedAt: x.receivedAt }); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async queryRecord(req: Record<string, unknown>) {
      records++;
      await wait(WAIT_MS);
      return { workRecordSpecificationID: req['spec'], anchor: req['anchor'], entries: [], counts: {}, complete: true, ms: WAIT_MS };
    },
    async queryWindow() { windows++; await wait(WAIT_MS); return { groups: [], next: null, complete: true, scanned: 0 }; },
    async querySignals(req: Record<string, unknown>) { return { elementId: req['element'], complete: true, scanned: 0, signals: [], next: null }; },
    async close() {},
  };
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => fakeClaude(), spawn, workDir: join(dir, 'work') }, claudeDir, mcp: undefined, connectorFor: () => broker } as never) as unknown as H;
  assert.equal((await h['useModel']!(m, BR, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  await h['setClaudeContext']!(true);
  const qs = await h['compareQuestions']!() as { id: string; en: string }[];
  const q = qs.find((x) => x.id === '8d')!;
  assert.ok(q !== undefined, 'the recording gives an 8D question');
  const started = Date.now();
  const r = await h['compareStart']!(q.en) as { ok: boolean };
  const took = Date.now() - started;
  const prog = await h['compareProgress']!() as { steps: { text: string; ms: number }[] } | undefined;
  await h['compareStop']!();
  await h['disconnect']!();
  const steps = (prog?.steps ?? []).map((s) => `${s.text}: ${s.ms} ms`).join('; ');
  t.diagnostic(`prepared in ${took} ms (record asked ${records}×, window ${windows}×): ${steps}`);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(records >= 1 && windows >= 1, `both waited on: record ${records}, window ${windows}`);
  assert.ok(took < 2 * WAIT_MS - 500, `prepared in ${took} ms — the two waits one after the other (${steps})`);
});
