// Desktop oracle 0.2.21 "security audit fixes" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "bitte nach dem coden noch ein security audit". Findings of the independent review, measured where possible:
//   A1 (finding 1, medium) the sessions read only their own folder: measured with claude 2.1.327 — in -p mode a Read outside the folder is
//      refused; --permission-mode dontAsk refuses Grep/Glob outside too and keeps the skill and the folder's files (--restricted drops the
//      project skill, so not that) → every lane runs with --permission-mode dontAsk
//   A2 (finding 3) two compareStart calls at the same moment: exactly one starts
//   A3 (finding 5) a lane's answer and its tool list are bounded (text ≤ 200 000 characters, tools ≤ 500)
//   A4 (finding 6) the recordings keep the newest 20 runs
//   A5 (finding 8) findClaude never takes a relative PATH entry
//   A6 (finding 4) the NATS connector ignores servers the broker announces (ignoreClusterUpdates) — the key goes to the URL given only
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-audit-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const run = await import('../src/main/compare-run.ts');
type H = Record<string, (...a: unknown[]) => Promise<any>>;

test('A1 every lane runs with --permission-mode dontAsk', () => {
  for (const lane of ['plain', 'plant'] as const) {
    const a = run.laneArgs(lane, join(dir, lane)) as string[];
    assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk', lane);
    assert.ok(!a.includes('--restricted'), 'the skill must load');
  }
});

test('A2 two starts at once: exactly one runs', async () => {
  const fake = join(dir, 'claude');
  writeFileSync(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on('end',()=>setTimeout(()=>{process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,num_turns:1,duration_ms:5,result:'ok'})+'\\n')},300));\n`);
  chmodSync(fake, 0o755);
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({ claude: { find: () => fake, spawn, workDir: join(dir, 'work') } } as never) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n');
  await h['ingestForTest']!(lines.map((l) => { const r = JSON.parse(l) as { stream?: string; subject: string; time: string; data: string }; return { topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }; }));
  await h['setClaudeContext']!(true);
  const rs = await Promise.all([h['compareStart']!('q one'), h['compareStart']!('q two')]);
  assert.equal(rs.filter((r) => r.ok).length, 1, JSON.stringify(rs));
});

test('A3 bounded answer and tool list', () => {
  let st = run.newLane('plain');
  const chunk = 'x'.repeat(10000);
  for (let i = 0; i < 40; i++) st = run.applyLine(st, JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: chunk } } }));
  assert.ok(st.text.length <= 200000, String(st.text.length));
  for (let i = 0; i < 700; i++) st = run.applyLine(st, JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: `f${i}.csv` } }] } }));
  assert.ok(st.tools.length <= 500, String(st.tools.length));
});

// SPEC CHANGE (owner 18.11.2026 ~20:50Z UTC: "und du schmeisst die videos zu 100% raus"): A4 withdrawn — nothing is recorded any more
test.skip('A4 the newest 20 recordings stay (withdrawn, see above)', () => { /* nothing is recorded any more */ });

test('A5 no relative PATH entry', () => {
  const seen: string[] = [];
  const found = run.findClaude({ PATH: ['bin', './tools', '/abs/one'].join(':'), HOME: '/home/u' }, 'linux', (p: string) => { seen.push(p); return p === 'bin/claude' || p === '/abs/one/claude'; });
  assert.equal(found, '/abs/one/claude');
  assert.ok(!seen.some((p) => !p.startsWith('/')), seen.join(' '));
});

test('A6 the connector ignores announced servers', () => {
  const src = readFileSync(join(root, 'packages', 'connector-nats', 'src', 'nats.ts'), 'utf8');
  assert.match(src, /ignoreClusterUpdates:\s*true/);
});

// A7 (live run 18.11. ~21:10Z: the plain lane failed with "a line over 1 MB" — a tool result of a grep over the exports is one stream-json
// line): an oversized line is skipped, the lane goes on and ends done; memory stays bounded
test('A7 an oversized line is skipped, the lane ends done', async () => {
  const fake = join(dir, 'claude-big');
  writeFileSync(fake, `#!${process.execPath}
process.stdin.resume();
process.stdin.on('end', () => {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  out({ type: 'system', subtype: 'init', model: 'fake' });
  out({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(3 * 1024 * 1024) }] } });
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'after the big line' } } });
  out({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, duration_ms: 10, result: 'after the big line' });
});
`);
  chmodSync(fake, 0o755);
  const lanes = { plain: mkdtempSync(join(dir, 'l1-')), plant: mkdtempSync(join(dir, 'l2-')) };
  const r = run.startCompare({ claude: fake, question: 'q', check: [], lanes, spawn });
  const st = await r.done;
  for (const l of ['plain', 'plant'] as const) {
    assert.equal(st.lanes[l].status, 'done', JSON.stringify({ ...st.lanes[l], text: st.lanes[l].text.slice(0, 80) }));
    assert.match(st.lanes[l].text, /after the big line/);
  }
});

// A8 (owner 18.11.2026: "ich hab unter windows nur claude desktop" · "aber claude desktop hat claude code"): Claude Desktop keeps its own
// Claude Code — not documented by Anthropic; reported under %APPDATA%\Claude\claude-code\<version>\claude.exe (macOS: ~/Library/Application
// Support/Claude/claude-code/<version>/claude). findClaude looks there after the PATH: the newest version, no version in the code
// SPEC CHANGE (owner 19.11.2026 ~07:10Z UTC on the demo laptop: "das mit dem login geht null"; measured there 18./19.11.: Claude Desktop's own
// Claude Code hangs when started from outside, even --version, and does not take a sign-in): its copy is never used — withdrawn, see
// r0221-standalone-only
test.skip('A8 the Claude Code of Claude Desktop is found, the newest version (withdrawn)', () => {
  const files = new Set(['C:\\Users\\u\\AppData\\Roaming\\Claude\\claude-code\\2.1.300\\claude.exe', 'C:\\Users\\u\\AppData\\Roaming\\Claude\\claude-code\\2.1.327\\claude.exe']);
  const dirs: Record<string, string[]> = { 'C:\\Users\\u\\AppData\\Roaming\\Claude\\claude-code': ['2.1.300', '2.1.327', '2.1.9'] };
  const p = run.findClaude({ PATH: '', USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', (f: string) => files.has(f), (d: string) => dirs[d] ?? []);
  assert.equal(p, 'C:\\Users\\u\\AppData\\Roaming\\Claude\\claude-code\\2.1.327\\claude.exe');
  const mac = run.findClaude({ PATH: '', HOME: '/Users/u' }, 'darwin', (f: string) => f === '/Users/u/Library/Application Support/Claude/claude-code/2.1.327/claude', (d: string) => (d === '/Users/u/Library/Application Support/Claude/claude-code' ? ['2.1.327'] : []));
  assert.equal(mac, '/Users/u/Library/Application Support/Claude/claude-code/2.1.327/claude');
  // the standalone install on the PATH still comes first
  const both = run.findClaude({ PATH: 'C:\\tools', USERPROFILE: 'C:\\Users\\u', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' }, 'win32', (f: string) => f === 'C:\\tools\\claude.exe' || files.has(f), (d: string) => dirs[d] ?? []);
  assert.equal(both, 'C:\\tools\\claude.exe');
});
