// apps/mcp (feat/mcp): the server over real stdio — a child process started as an MCP client would, on the core630 fixture model
// (a folder, no broker). The tools are the brief's seven + record_history (0.7.2-j J5c, PIN MOVED opt-b3) + order_context (0.7.2-j, PIN MOVED
// by opt-81 on opt-b3's mandate 18.11.2026), all read only; an answer is the context's Answer as JSON.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseArgs } from '../src/main.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const main = join(import.meta.dirname, '..', 'src', 'main.ts');
let dir = '';
let client: Client;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-stdio-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', main, 'mcp', '--model', `${dir}@fixture-core630-66e00d7`], cwd: join(root, 'apps', 'mcp'), stderr: 'ignore' }));
});
after(async () => { await client?.close(); rmSync(dir, { recursive: true, force: true }); });

const call = async (name: string, args: Record<string, unknown>) => {
  const r = await client.callTool({ name, arguments: args });
  return JSON.parse((r.content as { type: string; text: string }[])[0]!.text) as { result?: Record<string, unknown>; claims: unknown[]; unknown: unknown[]; model: Record<string, string> };
};

test('the seven tools of the brief + record_history + order_context (PIN MOVED 0.7.2-j, mandate opt-b3), every one read only', async () => {
  const { tools } = await client.listTools();
  // PIN MOVED 0.2.19 F7 (opt-b3, oracle author, 18.11.2026; owner "ssot sind die git schemas und der sim/mcp"): + model_sources (which sources
  // of the site deliver a profile, from git — read only)
  // PIN MOVED plan_check, machine_signals (opt-b3, 19.11.2026; owner's list „vor dem nächsten Lauf“: Arbeitsplan prüfen, Maschinensignale
  // über die Modell-ID — MCP F15): both read only. PIN MOVED model_gaps (20.11.2026, F16, owner: ftlinx-01 zuerst melden)
  // PIN MOVED window_query, work_record: the tools added in 0.2.22 (window figures summed in UNSaC; the work record of the context
  // layer) — this standalone server's list was not moved when they came
  assert.deepEqual(tools.map((t) => t.name).sort(), ['active_limits', 'check_edge', 'context_block', 'follow', 'get_element', 'joined_records', 'machine_signals', 'model_gaps', 'model_sources', 'order_context', 'plan_check', 'record_history', 'resolve_name', 'window_query', 'work_record']);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
});

test('resolve_name over stdio: sgm-04 → sgm-004, the model named (branch, commit, standard)', async () => {
  const a = await call('resolve_name', { name: 'sgm-04' });
  assert.equal(a.result?.['id'], 'sgm-004');
  assert.equal(a.result?.['elementId'], 'factory.werk1.sgm.line-a.sgm-004');
  assert.deepEqual(a.model, { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' });
});

test('check_edge and context_block over stdio', async () => {
  assert.deepEqual((await call('check_edge', { from: 'SegmentResponse', type: 'ACTUAL_EQUIPMENT', to: 'Machine' })).result, { verdict: 'conform', triple: 'SegmentResponse ACTUAL_EQUIPMENT Machine' });
  const b = await call('context_block', { element: 'sgm-08', article: '_V4_14-0204-004', to: '2026-11-17T10:00:00Z' });
  assert.equal((b.result?.['element'] as { id: string }).id, 'sgm-08');
  assert.equal((b.result?.['limits'] as { recipe: { version: string } }).recipe.version, '1.1.0');
  assert.ok(b.unknown.length > 0, 'the active-at-t gap is carried');
});

test('--replay: a recording in the hub form instead of a broker — joined_records sgm-004 finds its one segment response', async () => {
  const c = new Client({ name: 'test-replay', version: '0' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', main, 'mcp', '--model', `${dir}@fixture-core630-66e00d7`, '--replay', join(root, 'fixtures', 'mcp', 'werk1-core630-mini', 'recording.jsonl')], cwd: join(root, 'apps', 'mcp'), stderr: 'ignore' }));
  try {
    const r = await c.callTool({ name: 'joined_records', arguments: { element: 'sgm-004' } });
    const a = JSON.parse((r.content as { text: string }[])[0]!.text) as { result: { groups: { profileId: string; count: number; records: { id: string; relation: string }[] }[] } };
    const g = a.result.groups.find((x) => x.profileId === 'SMProfile-SegmentResponse')!;
    assert.equal(g.count, 1);
    assert.equal(g.records[0]!.id, 'RK-0000337775');
    assert.equal(g.records[0]!.relation, 'SegmentResponse ACTUAL_EQUIPMENT Machine');
  } finally { await c.close(); }
});

test('--broker and --replay exclude each other', () => {
  assert.throws(() => parseArgs(['--model', 'x@y', '--broker', 'wss://b', '--replay', 'r.jsonl']), /exclude each other/);
});

test('a secret is never taken as an argument', () => {
  assert.throws(() => parseArgs(['--model', 'x@y', '--access-key', 'eyJ']), /not taken as an argument/);
  // PIN MOVED 0.2.19 F5 (opt-b3, oracle author, 18.11.2026; owner "kein hardcoding"): no default site — without --site the site comes from the
  // model (its only site; several → an error naming them), so parseArgs leaves site out
  assert.deepEqual(parseArgs(['mcp', '--model', 'https://github.com/o/r@next', '--broker', 'wss://b']), { model: 'https://github.com/o/r', ref: 'next', cache: parseArgs(['--model', 'a']).cache, broker: 'wss://b' });
});
