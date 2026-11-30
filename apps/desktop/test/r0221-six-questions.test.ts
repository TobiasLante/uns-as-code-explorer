// Desktop oracle 0.2.21 "six questions, live first, sign in to Claude Code" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to
// make it pass. Owner 19.11.2026 ~06:10Z UTC (direct, on the demo laptop): "muss mich nur einloggen was allerdings komisch ist" (the Claude
// Code that Claude Desktop keeps has its own sign-in, measured: no Claude Code credentials on the laptop) · "die beiden reiter getauscht —
// live zuerst" · "bei live die fragen zu den 6 anthropic skills oben sehen, nicht nur zwei … vielleicht ein drop-down um platz zu sparen,
// aber die gesamte frage anzuzeigen + kopieren für claude desktop".
//   Q1 six questions from the loaded data, one per Claude for Manufacturing skill, in this order: 8d (root-cause-capa), ncr (ncr-writeup),
//      lot (inspection-to-capa), breakdown (breakdown-diagnosis), morning (morning-plant-pulse), names (data-consolidate); each names its
//      skill, and that skill exists in the plugin the app carries
//   Q2 the NCR question names an inspection lot of the session whose record carries a REJECT or REWORK decision (no key in the code)
//   Q3 the page: the questions in a drop-down (#stage-qselect), the whole question shown (#stage-qfull) with a copy button (#stage-qcopy);
//      the first way is live
//   Q4 "Sign in to Claude Code": a visible window with the Claude Code the Explorer found (its path, quoted) — nothing from the page
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-six-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Rec = { stream?: string; subject: string; time: string; data: string };
const recording: Rec[] = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Rec);

async function questions(): Promise<{ id: string; en: string; de: string; skill?: string; check: string[] }[]> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!(recording.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return await h['compareQuestions']!();
}

test('Q1 six questions, one per Claude for Manufacturing skill', async () => {
  const q = await questions();
  assert.deepEqual(q.map((x) => x.id), ['8d', 'ncr', 'lot', 'breakdown', 'morning', 'names']);
  const want: Record<string, string> = { '8d': 'root-cause-capa', ncr: 'ncr-writeup', lot: 'inspection-to-capa', breakdown: 'breakdown-diagnosis', morning: 'morning-plant-pulse', names: 'data-consolidate' };
  for (const x of q) {
    assert.equal(x.skill, want[x.id], x.id);
    assert.ok(existsSync(join(root, 'vendor', 'claude-for-manufacturing', 'skills', x.skill!, 'SKILL.md')), x.skill);
    assert.ok(x.en.length > 20 && x.de.length > 20 && x.check.length > 0, x.id);
  }
});

test('Q2 the NCR question names a rejected inspection lot of the session', async () => {
  const ncr = (await questions()).find((x) => x.id === 'ncr')!;
  const key = /inspection lot (\S+?)[:,]/.exec(ncr.en)?.[1];
  assert.ok(key !== undefined, ncr.en);
  const rec = recording.find((r) => r.subject.includes('.InspectionLot.') && r.data.includes(key!));
  assert.ok(rec !== undefined, `${key} is in the recording`);
  assert.match(rec!.data, /"(REJECT|REWORK)"/i, 'its record carries a reject or rework decision');
  assert.ok(!readFileSync(join(app, 'src', 'main', 'compare.ts'), 'utf8').includes(key!), 'not in the code');
});

test('Q3 a drop-down, the whole question, a copy button; live first', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(/<select[^>]*id="stage-qselect"/.test(html));
  assert.ok(html.includes('id="stage-qfull"') && html.includes('id="stage-qcopy"'));
  const modes = /id="stage-modes"[\s\S]*?<\/nav>/.exec(html)![0];
  assert.deepEqual([...modes.matchAll(/data-mode="([^"]+)"/g)].map((m) => m[1]), ['live', 'desktop-two', 'desktop-seq']);
});

// SPEC CHANGE (measured on the owner's demo laptop 19.11.2026 ~08:25Z UTC, owner: "es geht kein fenster auf"): started from the app, the
// window inherited "hidden" and the command's quotes were mangled — the command now goes encoded (-EncodedCommand) with -WindowStyle Normal;
// the readable-text check is withdrawn, r0221-visible-window checks the decoded commands
test.skip('Q4 sign in to Claude Code: a visible window with the found Claude Code (withdrawn)', async () => {
  const run = await import('../src/main/compare-run.ts');
  const calls: { cmd: string; args: string[] }[] = [];
  const spawn = ((cmd: string, args: string[]) => { calls.push({ cmd, args }); return { on: () => undefined, unref: () => undefined }; }) as never;
  const p = "C:\\Users\\o'neil\\AppData\\Roaming\\Claude\\claude-code\\2.1.326\\d31a\\claude.exe";
  assert.equal(run.signInClaudeCode(spawn, 'win32', p).ok, true);
  const line = [calls[0]!.cmd, ...calls[0]!.args].join(' ');
  assert.match(line, /powershell/i);
  // oracle fix before green (opt-b3): the path sits in a PowerShell string inside a PowerShell string — the inner window must see o''neil,
  // so the outer string carries o''''neil (a single doubling, as first written here, breaks the inner command)
  assert.ok(line.includes("& ''C:\\Users\\o''''neil\\"), 'the path quoted for PowerShell: ' + line);
  calls.length = 0;
  assert.equal(run.signInClaudeCode(spawn, 'linux', '/home/u/.local/bin/claude').ok, true);
  assert.ok([calls[0]!.cmd, ...calls[0]!.args].join(' ').includes('/home/u/.local/bin/claude'));
  const { createHandlers } = await import('../src/main/handlers.ts');
  calls.length = 0;
  const h = createHandlers({ claude: { find: () => '/opt/x/claude', spawn, workDir: join(dir, 'w') } } as never) as unknown as H;
  assert.equal((await h['claudeSignIn']!('evil; rm -rf /')).ok, true);
  const all = JSON.stringify(calls);
  assert.ok(all.includes('/opt/x/claude') && !all.includes('rm -rf'));
  const none = createHandlers({ claude: { find: () => undefined, spawn, workDir: join(dir, 'w2') } } as never) as unknown as H;
  assert.equal((await none['claudeSignIn']!()).ok, false);
});
