// apps/mcp --http (0.2.19, 18.11.2026): the replay served over the desktop app's loopback HTTP host instead of stdio — started on port 0,
// the port read from stderr ("listening on <url>"), the tools listed and one called over Streamable HTTP.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { parseArgs } from '../src/main.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const main = join(import.meta.dirname, '..', 'src', 'main.ts');
let dir = '';
let child: ChildProcess | undefined;
let url = '';
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-http-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  child = spawn(process.execPath, ['--import', 'tsx', main, 'mcp', '--model', `${dir}@fixture-core630-66e00d7`, '--replay', join(root, 'fixtures', 'mcp', 'werk1-core630-mini', 'recording.jsonl'), '--http', '0'], { cwd: join(root, 'apps', 'mcp'), stdio: ['ignore', 'ignore', 'pipe'] });
  url = await new Promise<string>((res, rej) => {
    let err = '';
    child!.stderr!.on('data', (d: Buffer) => { err += d.toString(); const m = /listening on (http:\/\/127\.0\.0\.1:\d+\/mcp)/.exec(err); if (m) res(m[1]!); });
    child!.on('exit', (code) => rej(new Error(`exited ${code}: ${err}`)));
  });
});
after(() => { child?.kill(); rmSync(dir, { recursive: true, force: true }); });

test('--http: the tools over the loopback, a replay answer', async () => {
  const c = new Client({ name: 'test-http', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(url)));
  try {
    const { tools } = await c.listTools();
    // PIN MOVED plan_check, machine_signals (opt-b3, 19.11.2026, MCP F15, owner's list): 10 → 12 → 13 tools (model_gaps, F16)
    // PIN MOVED window_query, work_record: the tools added in 0.2.22 — 13 → 15; this list was not moved when they came
    assert.equal(tools.length, 15);
    for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
    const r = await c.callTool({ name: 'joined_records', arguments: { element: 'sgm-004' } });
    const a = JSON.parse((r.content as { text: string }[])[0]!.text) as { result: { groups: { profileId: string; count: number }[] } };
    assert.equal(a.result.groups.find((g) => g.profileId === 'SMProfile-SegmentResponse')?.count, 1);
  } finally { await c.close(); }
});

test('--http [port]: absent = the plugin port 38795, a number, else refused', () => {
  assert.equal(parseArgs(['--model', 'x@y', '--http']).http, 38795);
  assert.equal(parseArgs(['--model', 'x@y', '--http', '--replay', 'r.jsonl']).http, 38795);
  assert.equal(parseArgs(['--model', 'x@y', '--http', '0']).http, 0);
  assert.throws(() => parseArgs(['--model', 'x@y', '--http', 'abc']), /port number/);
  assert.equal(parseArgs(['--model', 'x@y']).http, undefined);
});
