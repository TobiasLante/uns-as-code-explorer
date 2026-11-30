// Desktop oracle 0.2.21 "readiness before a run, problems in plain sight, Python as the computer has it, a true breakdown question, the skill's
// time rule" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 19.11.2026 (direct, after a live run on the demo laptop): "sollten wir fehler nicht irgendwie prominent darstellen? bzw. auch python
// vorher prüfen im set-up?" → "ja". Measured on the laptop: python3 and python are the Microsoft Store's stubs (WindowsApps), the real
// Python answers to "py -3"; both lanes said "python3 is not installed". The breakdown question said "cnc-01 has stopped" while it ran.
// opt-81 19.11.: Claude inferred a creation time from when a record first appeared — a rule for the skill.
//   Y1 detectPython: the first interpreter that really runs — Windows: py -3, python, python3; elsewhere python3, python — a Store stub (it
//      does not run) is skipped; none → undefined
//   Y2 the prompt names the detected command for the plugin's scripts ("py -3 -I .claude-lane/…"), the same for both lanes
//   Y3 readiness(): claude, python, mcp, model, broker — each ok or not with a fix; the Set-up page has #readiness, the stage #stage-blockers
//   Y4 a lane's problems: a tool result that was refused or timed out is counted with the tool and the reason (problems[]), and the lane head
//      has a place for them ([data-f="problems"])
//   Y5 the breakdown question names a machine whose run status (the model's RUNNING/IDLE/STOPPED/MAINTENANCE property) is not RUNNING
//      ("has stopped"); with none it asks a neutral check ("Check machine …:") — never "has stopped" for a running machine
//   Y6 the skill: a creation time is never inferred from first appearance or an updated time; planned times are the plan as recorded, an
//      actual start after the planned one is lateness, not late booking (SKILL.md and references/unknowns.md)
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-ready-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const run = await import('../src/main/compare-run.ts');

test('Y1 the interpreter that really runs', async () => {
  const works = (ok: string[]) => async (cmd: string, args: string[]) => (ok.includes([cmd, ...args.slice(0, args[0] === '-3' ? 1 : 0)].join(' ')) ? { ok: true, out: 'Python 3.12.4' } : { ok: false, out: 'Python was not found; run without arguments to install from the Microsoft Store' });
  assert.deepEqual(await run.detectPython('win32', works(['py -3'])), { cmd: 'py -3', version: 'Python 3.12.4' });
  assert.deepEqual(await run.detectPython('win32', works(['python'])), { cmd: 'python', version: 'Python 3.12.4' });
  assert.deepEqual(await run.detectPython('linux', works(['python3'])), { cmd: 'python3', version: 'Python 3.12.4' });
  assert.equal(await run.detectPython('win32', works([])), undefined);
});

test('Y2 the prompt names the detected command', () => {
  const p = run.promptFor('q', 'Europe/Berlin', 'py -3') as string;
  assert.match(p, /py -3 -I \.claude-lane\/claude-for-manufacturing\/shared\/scripts\/plant_setup\.py/);
  assert.ok(!/python3 -I/.test(p), 'not the Store stub\'s name');
});

test('Y3 readiness before a run', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => undefined, spawn: (() => { throw new Error('no'); }) as never, workDir: join(dir, 'w'), python: async () => undefined } } as never) as unknown as H;
  const r = await h['readiness']!();
  const ids = r.checks.map((c: { id: string }) => c.id);
  for (const id of ['claude', 'python', 'mcp', 'model', 'broker']) assert.ok(ids.includes(id), id);
  for (const c of r.checks) assert.ok(typeof c.ok === 'boolean' && typeof c.text === 'string' && (c.ok || (typeof c.fix === 'string' && c.fix.length > 10)), JSON.stringify(c));
  assert.equal(r.checks.find((c: { id: string }) => c.id === 'claude').ok, false);
  assert.equal(r.checks.find((c: { id: string }) => c.id === 'python').ok, false);
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const setup = html.slice(html.indexOf('id="mcp-setup"'), html.indexOf('id="mcp-compare"'));
  assert.ok(setup.includes('id="readiness"'));
  assert.ok(html.includes('id="stage-blockers"'));
});

test('Y4 refused and timed-out tools are counted', () => {
  let st = run.newLane('plant');
  const res = (content: string, is_error = true) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', is_error, content }] } });
  st = run.applyLine(st, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Bash', input: { command: 'python3 -I x.py' } }] } }));
  st = run.applyLine(st, res('Permission to use Bash has been denied because Claude Code is running in don\'t ask mode.'));
  st = run.applyLine(st, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u', name: 'mcp__uns-explorer__order_context', input: { id: 'CO-1' } }] } }));
  st = run.applyLine(st, res('MCP error -32001: Request timed out'));
  st = run.applyLine(st, res('fine', false));
  assert.equal(st.problems?.length, 2, JSON.stringify(st.problems));
  assert.match(st.problems![0]!.why, /denied|refused/i);
  assert.match(st.problems![1]!.why, /timed out/i);
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  assert.ok(/id="lane-plain"[\s\S]*?data-f="problems"/.test(html) && /id="lane-plant"[\s\S]*?data-f="problems"/.test(html));
});

async function questions(edit?: (recs: { stream?: string; subject: string; time: string; data: string }[]) => typeof recs) {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const recs = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { stream?: string; subject: string; time: string; data: string });
  await h['ingestForTest']!((edit ? edit(recs) : recs).map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return (await h['compareQuestions']!()) as { id: string; en: string }[];
}

// oracle fix before green (opt-b3, 19.11.2026): the first version took Act_Status_Phase = "HOLD" for a stopped machine — HOLD is the holding-
// pressure phase of every injection cycle (profile: "Euromap-77 cycle phase"), the same mistake as the question's. The machine's run status
// is the model's status property with the code list RUNNING / IDLE / STOPPED / MAINTENANCE (SMProfile-Machine Act_Status_Machine); the
// recording carries none, so no machine there may be called stopped.
test('Y5 "has stopped" only for a machine whose status says it is not running', async () => {
  const b = (await questions()).find((q) => q.id === 'breakdown')!;
  assert.ok(!/has stopped/.test(b.en) && /^Check machine \S+:/.test(b.en), 'the recording has no machine status: ' + b.en);
  const identity = JSON.parse(execFileSync('git', ['-C', join(dir, readdirSync(dir).find((x) => x.startsWith('model-'))!), 'show', 'HEAD:sites/werk1/mappings/machine-identity.json'], { encoding: 'utf8' })) as { machines: { busMachineId: string; erpMachineRefAliases?: string[] }[] };
  const namesOf = (m: string) => [m, ...(identity.machines.find((x) => x.busMachineId === m)?.erpMachineRefAliases ?? [])];
  const status = (machine: string, value: string) => (recs: { stream?: string; subject: string; time: string; data: string }[]) => [...recs, {
    stream: 'FACTORY_TRANSACTIONAL', time: '2026-11-17T20:34:00.000Z', subject: `factory.werk1.sgm.line-a.${machine}.InjectionMoldingMachine.event.Act_Status_Machine`,
    data: JSON.stringify({ attr: 'Act_Status_Machine', delivery: 'transactional', element_id: machine, quality: 'Good', timestamp: '2026-11-17T20:34:00.000Z', value }),
  }];
  const stopped = (await questions(status('sgm-005', 'STOPPED'))).find((q) => q.id === 'breakdown')!;
  const m = /^Machine (\S+) has stopped/.exec(stopped.en);
  assert.ok(m && namesOf('sgm-005').includes(m[1]!), stopped.en);
  const running = (await questions(status('sgm-005', 'RUNNING'))).find((q) => q.id === 'breakdown')!;
  assert.ok(!/has stopped/.test(running.en) && /^Check machine \S+:/.test(running.en), running.en);
});

test('Y6 the skill: no creation time from first appearance; planned vs actual', () => {
  const skill = readFileSync(join(root, 'skills', 'unsac-context', 'SKILL.md'), 'utf8');
  assert.match(skill, /creat(ion|ed) time/i);
  assert.match(skill, /first appear/i);
  assert.match(skill, /created_at/);
  assert.match(skill, /lateness/i);
  const unknowns = readFileSync(join(root, 'skills', 'unsac-context', 'references', 'unknowns.md'), 'utf8');
  assert.match(unknowns, /creat(ion|ed)/i);
});

// Y7 (owner 19.11.2026: "in der nächsten version würde ich gerne ein copy button in beiden fenstern haben für den inhalt"): each lane has a
// copy button for its answer, and the stage copies the lane's answer text
test('Y7 a copy button in each lane', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  for (const lane of ['lane-plain', 'lane-plant']) {
    const i = html.indexOf(`id="${lane}"`);
    assert.ok(/data-f="copy"/.test(html.slice(i, html.indexOf('</article>', i))), lane);
  }
  assert.match(readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8'), /data-f="copy"|f\('copy'\)[\s\S]{0,300}copyText\(/);
});

test('Y8 a Readiness sub-tab with the fixes as buttons', () => {
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const nav = /id="mcp-subtabs"[\s\S]*?<\/nav>/.exec(html)![0];
  assert.match(nav, /data-sub="readiness"/);
  const sec = html.slice(html.indexOf('id="mcp-readiness"'), html.indexOf('id="mcp-compare"'));
  assert.ok(sec.includes('id="readiness"'), 'the checks in the Readiness tab');
  for (const b of ['rd-install', 'rd-signin', 'rd-desktop', 'rd-recheck']) assert.ok(sec.includes(`id="${b}"`), b);
  assert.match(readFileSync(join(app, 'src', 'renderer', 'stage.ts'), 'utf8'), /data-sub="readiness"[\s\S]{0,200}classList\.toggle\('warn'/);
});
