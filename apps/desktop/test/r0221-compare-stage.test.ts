// Desktop oracle 0.2.21 "Compare: two Claude sessions side by side" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 (direct): "MCP/Claude mit zwei Reitern: einmal das set-up und einmal compare. Das Compare muss aber ein super mega design
// haben" → "wir machen zwei session". Two Claude Code sessions run at the same time on the same question, the same prompt and the same
// system exports; they differ only in the plant context: the right one has the skill (unsac-context) and the Explorer's MCP server.
//   S1 the page: view-mcp has two sub-tabs (#mcp-subtabs, data-sub "setup" | "compare"); #mcp-setup holds the set-up ("Set up Claude",
//      #ask-claude, #cfm); #mcp-compare holds the stage #compare-stage: lanes #lane-plain and #lane-plant, the question picker
//      #stage-questions, a free question #stage-ask, #stage-run, #stage-replay, #stage-full (presentation)
//   S2 the command line of a lane: claude -p, stream-json (with partial messages), only Read/Glob/Grep/Skill as tools — never Bash, Write,
//      Edit, NotebookEdit, WebFetch, WebSearch —, only the MCP config of the lane (--strict-mcp-config, a file in the lane), project settings
//      only, no session kept; the plant lane allows its MCP server's tools; the question is never an argument (it goes on stdin)
//   S3 the lanes' folders: the same raw system exports in both (byte-equal); the plant lane adds .claude/skills/unsac-context (SKILL.md +
//      references) and an MCP config naming the Explorer's server (http, 127.0.0.1); the plain lane: no .claude, no element_id column,
//      an MCP config with no server
//   S4 the stream of a real run (recorded with claude 2.1.327): the answer text, the tool calls (name + what), done with the time and turns
//   S5 a run: both sessions start before either ends (parallel), each gets the same prompt on stdin, the state ends done for both; the run
//      is recorded and can be replayed (marked as a recording, same lanes)
//   S6 Claude Code not found: the run does not start, the message names Claude Code and where to get it
//   S7 the plant context switched off: the live comparison switches it on itself and starts (PIN MOVED 21.11.2026, owner)
//   E1 the edition comes from the NATS access key: the JWT tag edition:special → "Special Edition" until its expiry date
//   E2 the twins (opt-81): a key without tags, a key with another edition tag, no key, not a JWT → no edition
//   E3 status() after connecting with a tagged key names the edition; the header has the badge element #edition
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-stage-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const run = await import('../src/main/compare-run.ts');
const FORBIDDEN = ['Bash', 'Write', 'Edit', 'NotebookEdit', 'WebFetch', 'WebSearch'];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function bundleModel(): string {
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  return d;
}
async function loaded(env: Record<string, unknown>): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers(env) as unknown as H;
  assert.equal((await h['useModel']!(bundleModel(), 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  return h;
}
/** a stand-in for claude: logs its start, its args and its stdin, waits, then answers in stream-json */
function fakeClaude(): { path: string; log: string } {
  const log = join(dir, 'fake.log');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!${process.execPath}
const fs = require('node:fs');
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ ev: 'start', at: Date.now(), cwd: process.cwd(), args: process.argv.slice(2), input }) + '\\n');
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  out({ type: 'system', subtype: 'init', cwd: process.cwd(), tools: ['Read'], mcp_servers: [], model: 'fake' });
  setTimeout(() => {
    out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'x.csv' } }] } });
    out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'answer from ' + process.cwd().split(/[\\\\/]/).pop() } } });
    out({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, duration_ms: 700, result: 'answer from ' + process.cwd().split(/[\\\\/]/).pop() });
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ ev: 'end', at: Date.now() }) + '\\n');
  }, 700);
});
`);
  chmodSync(path, 0o755);
  return { path, log };
}

test('S1 the page: two sub-tabs, the stage', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const view = html.slice(html.indexOf('id="view-mcp"'), html.indexOf('id="view-topics"'));
  assert.ok(/id="mcp-subtabs"/.test(view) && /data-sub="setup"/.test(view) && /data-sub="compare"/.test(view));
  const setup = view.slice(view.indexOf('id="mcp-setup"'), view.indexOf('id="mcp-compare"'));
  assert.ok(view.indexOf('id="mcp-setup"') > 0 && view.indexOf('id="mcp-compare"') > view.indexOf('id="mcp-setup"'));
  for (const s of ['Set up Claude', 'id="ask-claude"', 'id="cfm"']) assert.ok(setup.includes(s), s);
  const stage = view.slice(view.indexOf('id="mcp-compare"'));
  // SPEC CHANGE (owner 18.11.2026 ~20:50Z UTC: "und du schmeisst die videos zu 100% raus"): no #stage-replay any more (r0221-no-recordings R1)
  for (const id of ['compare-stage', 'lane-plain', 'lane-plant', 'stage-questions', 'stage-ask', 'stage-run', 'stage-full']) assert.ok(stage.includes(`id="${id}"`), id);
});

test('S2 the command line of a lane', () => {
  for (const lane of ['plain', 'plant'] as const) {
    const laneDir = join(dir, 'args-' + lane);
    const a = run.laneArgs(lane, laneDir) as string[];
    assert.ok(a.includes('-p') && a[a.indexOf('--output-format') + 1] === 'stream-json' && a.includes('--include-partial-messages') && a.includes('--verbose'), a.join(' '));
    const tools = a[a.indexOf('--tools') + 1]!.split(',');
    // SPEC CHANGE (owner 19.11.2026 ~08:20Z UTC: "ja bitte" to letting Claude for Manufacturing's own scripts run): Bash/PowerShell are in the
    // tools, but dontAsk allows only the prefix rules of the plugin's scripts (r0221-cfm-scripts P1); Write, Edit, NotebookEdit, WebFetch,
    // WebSearch stay out
    assert.deepEqual([...tools].sort(), ['Bash', 'Glob', 'Grep', 'PowerShell', 'Read', 'Skill']);
    for (const f of FORBIDDEN.filter((x) => x !== 'Bash')) assert.ok(!a.some((x) => x.split(/[ ,]/).includes(f)), `${lane}: ${f}`);
    assert.ok(a.includes('--strict-mcp-config') && a[a.indexOf('--mcp-config') + 1]!.startsWith(laneDir), 'the lane\'s own MCP config file');
    assert.equal(a[a.indexOf('--setting-sources') + 1], 'project');
    assert.ok(a.includes('--no-session-persistence'));
    const allowed = a.includes('--allowedTools') ? a[a.indexOf('--allowedTools') + 1]! : '';
    // SPEC CHANGE (see above): the plain lane's allowed tools are the plugin's script rules only
    if (lane === 'plant') assert.ok(/^mcp__uns-explorer/.test(allowed), allowed); else assert.ok(!/^mcp__/.test(allowed) && /^(Bash|PowerShell)\(/.test(allowed), allowed);
    assert.ok(!a.some((x) => /machine|order|lot/i.test(x)), 'no question in the arguments');
  }
});

test('S3 the lanes\' folders', async () => {
  const h = await loaded({});
  const exp = join(dir, 'exp');
  assert.equal((await h['exportsFor']!(exp)).ok, true);
  const files = readdirSync(exp).map((name) => ({ name, rows: 0, text: readFileSync(join(exp, name), 'utf8') }));
  const skill = join(root, 'skills', 'unsac-context');
  const l = await run.prepareLanes(join(dir, 'lanes'), files, skill, 'http://127.0.0.1:38795/mcp') as { plain: string; plant: string };
  for (const f of files) assert.equal(readFileSync(join(l.plain, f.name), 'utf8'), readFileSync(join(l.plant, f.name), 'utf8'), f.name);
  assert.ok(!existsSync(join(l.plain, '.claude')));
  assert.ok(!files.some((f) => readFileSync(join(l.plain, f.name), 'utf8').split('\n')[0]!.includes('element_id')));
  assert.ok(existsSync(join(l.plant, '.claude', 'skills', 'unsac-context', 'SKILL.md')));
  assert.ok(readdirSync(join(l.plant, '.claude', 'skills', 'unsac-context', 'references')).length > 0);
  const cfgOf = (d: string, lane: 'plain' | 'plant') => { const a = run.laneArgs(lane, d) as string[]; return JSON.parse(readFileSync(a[a.indexOf('--mcp-config') + 1]!, 'utf8')) as { mcpServers: Record<string, { type: string; url: string }> }; };
  assert.deepEqual(cfgOf(l.plain, 'plain').mcpServers, {});
  const s = cfgOf(l.plant, 'plant').mcpServers['uns-explorer'];
  assert.ok(s && s.type === 'http' && /^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(s.url), JSON.stringify(s));
});

test('S4 the stream of a real run', () => {
  let st = run.newLane('plain');
  for (const line of readFileSync(join(import.meta.dirname, 'fixtures', 'claude-stream-json.jsonl'), 'utf8').trim().split('\n')) st = run.applyLine(st, line);
  assert.equal(st.status, 'done');
  assert.equal(st.text.trim(), 'The header has two columns: a and b.');
  assert.equal(st.tools.length, 1);
  assert.equal(st.tools[0]!.name, 'Read');
  assert.match(st.tools[0]!.detail, /x\.csv/);
  assert.equal(st.turns, 2);
  assert.ok(st.ms > 0);
  assert.equal(st.model, 'claude-opus-5-5');
});

test('S5 a run: both at once, the same prompt, recorded', async () => {
  const fake = fakeClaude();
  const h = await loaded({ claude: { find: () => fake.path, spawn, workDir: join(dir, 'work') }, mcp: undefined });
  await h['setClaudeContext']!(true);
  const r = await h['compareStart']!('Which machine made lot L-1?');
  assert.equal(r.ok, true, JSON.stringify(r));
  let st: any;
  for (let i = 0; i < 100; i++) { st = await h['compareState']!(); if (st?.lanes.plain.status === 'done' && st?.lanes.plant.status === 'done') break; await wait(100); }
  assert.equal(st.lanes.plain.status, 'done', JSON.stringify(st.lanes.plain));
  assert.equal(st.lanes.plant.status, 'done', JSON.stringify(st.lanes.plant));
  assert.equal(st.live, true);
  const ev = readFileSync(fake.log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { ev: string; at: number; input?: string; cwd?: string });
  const starts = ev.filter((e) => e.ev === 'start'), ends = ev.filter((e) => e.ev === 'end');
  assert.equal(starts.length, 2);
  assert.ok(Math.max(...starts.map((e) => e.at)) < Math.min(...ends.map((e) => e.at)), 'both started before either ended');
  assert.equal(starts[0]!.input, starts[1]!.input, 'the same prompt');
  assert.ok(starts[0]!.input!.includes('Which machine made lot L-1?'));
  assert.ok(/answer from/.test(st.lanes.plant.text));
  // SPEC CHANGE (owner 18.11.2026 ~20:50Z UTC: "und du schmeisst die videos zu 100% raus"): the run is no longer recorded and replayed (r0221-no-recordings R2 says nothing is written)
});

test('S6 Claude Code not found', async () => {
  const h = await loaded({ claude: { find: () => undefined, spawn, workDir: join(dir, 'work6') } });
  await h['setClaudeContext']!(true);
  const r = await h['compareStart']!('q');
  assert.equal(r.ok, false);
  assert.match(r.message, /Claude Code/);
  assert.match(r.message, /claude\.com\/claude-code/);
});

// PIN MOVED S7 (owner 21.11.2026 on the laptop: „brauchen wir das plant context für claude oben rechts????“): the live comparison no longer
// refuses — it switches the plant context on itself (the switch serves the Claude Desktop ways only and is hidden in the live view)
test('S7 the plant context off: the live comparison switches it on and starts', async () => {
  const fake = fakeClaude();
  const h = await loaded({ claude: { find: () => fake.path, spawn, workDir: join(dir, 'work7') } });
  await h['setClaudeContext']!(false);
  const r = await h['compareStart']!('q') as { ok: boolean; message?: string };
  assert.ok(!(r.ok === false && /Plant context for Claude/.test(r.message ?? '')), JSON.stringify(r));
  assert.equal((await h['mcpStatus']!() as { contextOn: boolean }).contextOn, true);
  // the run this started is stopped and waited for: its lanes still wrote into the folder while after() removed it (ENOTEMPTY, QA 27.11.)
  await h['compareStop']!();
  for (let i = 0; i < 100; i++) { const st = await h['compareState']!() as { lanes?: Record<string, { status: string }> } | undefined; if (!st?.lanes || Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status))) break; await wait(100); }
});

const jwt = (claims: Record<string, unknown>) => ['eyJ0eXAiOiJKV1QiLCJhbGciOiJlZDI1NTE5LW5rZXkifQ', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const EXP = Date.parse('2026-12-16T12:00:00Z') / 1000;

test('E1 the edition from the access key', () => {
  assert.deepEqual(run.editionOf(jwt({ name: 'x', exp: EXP, nats: { tags: ['edition:special'], type: 'user' } })), { name: 'Special Edition', until: '2026-12-16' });
});

test('E2 the twins: no edition', () => {
  assert.equal(run.editionOf(jwt({ name: 'x', exp: EXP, nats: { type: 'user' } })), undefined);
  assert.equal(run.editionOf(jwt({ name: 'x', exp: EXP, nats: { tags: ['edition:other'] } })), undefined);
  assert.equal(run.editionOf(undefined), undefined);
  assert.equal(run.editionOf('not a jwt'), undefined);
});

test('E3 status names the edition, the header has the badge', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const ok = { kind: 'nats', async connect() {}, async subscribeAll() {}, info: () => ({ kind: 'nats', url: '', streams: [] }), async close() {} };
  const h = createHandlers({ connectorFor: () => ok } as never) as unknown as H;
  assert.equal((await h['connect']!({ kind: 'nats', url: 'wss://broker.example', accessKey: jwt({ exp: EXP, nats: { tags: ['edition:special'] } }) })).ok, true);
  assert.deepEqual((await h['status']!()).edition, { name: 'Special Edition', until: '2026-12-16' });
  assert.equal((await h['connect']!({ kind: 'nats', url: 'wss://broker.example', accessKey: jwt({ exp: EXP, nats: {} }) })).ok, true);
  assert.equal((await h['status']!()).edition, undefined);
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8');
  const bar = html.slice(0, html.indexOf('<main'));
  assert.ok(/id="edition"/.test(bar), 'the badge sits in the header');
});
