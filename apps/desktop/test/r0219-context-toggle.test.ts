// Desktop oracle 0.2.19 rc5 "Plant context for Claude: on/off" (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "wichtig ist, dass wir zeigen, dass wir die lücke schließen … einmal die skills ohne unsac laufen lassen und einmal mit —
// also eine art toggle" · "genau. an/aus — vom user wählbar". The user switches the plant context for Claude in the app; Claude needs no
// reconnect (the MCP server stays up), and with the context off every tool says so — the skills then work without it.
//   T1 handlers: setClaudeContext(on) → the status; mcpStatus().contextOn (default true); saved in the settings (mcp.contextOn) and read back
//      by a new handlers instance on the same settings file
//   T2 off: every tool answer (mcpTry and a real MCP client on the host) is { result: undefined, claims: [], unknown: [one unknown whose
//      reason is "the plant context for Claude is switched off in the UNS-as-Code Explorer"], model: null } — whatever model is loaded; the
//      tool list stays the same (10 tools); the call is still logged
//   T3 on again: the next call answers from the model at once (no reconnect)
//   T4 (PIN MOVED 22.11.2026, owner): no switch on any tab, no text names it
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-ctx-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const crypt = { available: async () => true, encrypt: async (p: string) => Buffer.from('k1:' + p), decrypt: async (b: Buffer) => b.toString('utf8').slice(3) };
type H = Record<string, (...a: unknown[]) => Promise<any>>;
const OFF = /the plant context for Claude is switched off in the UNS-as-Code Explorer/;

async function handlers(file: string): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  return createHandlers({ settingsFile: file, crypt, mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 } } as never) as unknown as H;
}
async function loadModel(h: H) {
  const d = join(dir, 'model');
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  const r = await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1');
  assert.equal(r.ok, true, JSON.stringify(r));
}

test('T1–T3 the switch: saved, off answers say so, on again answers at once', async () => {
  const file = join(dir, 's.json');
  const h = await handlers(file);
  await loadModel(h);
  assert.equal((await h['mcpStatus']!()).contextOn, true, 'on by default');
  const on1 = await h['mcpTry']!('resolve_name', { name: 'sgm-04' }) as { result?: { elementId?: string } };
  assert.equal(on1.result?.elementId, 'factory.werk1.sgm.line-a.sgm-004');

  const st = await h['setClaudeContext']!(false);
  assert.equal(st.contextOn, false);
  const off = await h['mcpTry']!('resolve_name', { name: 'sgm-04' }) as { result?: unknown; claims: unknown[]; unknown: { reason: string }[]; model: unknown };
  assert.equal(off.result, undefined);
  assert.deepEqual(off.claims, []);
  assert.equal(off.model, null);
  assert.ok(off.unknown.length === 1 && OFF.test(off.unknown[0]!.reason), JSON.stringify(off));

  // a real MCP client on the app's host: same answer, same 10 tools, the call logged
  const s = await h['mcpStatus']!();
  assert.equal(s.running, true, JSON.stringify(s));
  const c = new Client({ name: 'claude-code', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${s.port}/mcp`)));
  // PIN MOVED plan_check, machine_signals (opt-b3, 19.11.2026, MCP F15, owner's list): 10 → 12 → 13 tools (model_gaps, F16)
  // PIN MOVED window_query (opt-b3, 20.11.2026, F22, owner decision „window questions summed in UNSaC central“): 13 → 14 tools, reads only
  assert.equal((await c.listTools()).tools.length, 15);
  const r = JSON.parse(((await c.callTool({ name: 'order_context', arguments: { order: 'CO-1' } })).content as { text: string }[])[0]!.text) as { unknown: { reason: string }[] };
  assert.ok(r.unknown.some((u) => OFF.test(u.reason)), JSON.stringify(r));
  assert.equal((await h['mcpStatus']!()).calls[0]?.tool, 'order_context');

  // PIN MOVED (owner 22.11.2026: „wieso hast du nicht überall plant context für claude rausgenommen?“): there is no switch any more — a
  // switch-off is not kept over a restart, the context is on at every start (only the Claude Desktop way "one after the other" turns it off
  // for its step 1, through setClaudeContext)
  const again = await handlers(file);
  assert.equal((await again['mcpStatus']!()).contextOn, true, 'on again after a restart');

  // on again: the same client, no reconnect
  await h['setClaudeContext']!(true);
  const back = JSON.parse(((await c.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } })).content as { text: string }[])[0]!.text) as { result?: { elementId?: string } };
  assert.equal(back.result?.elementId, 'factory.werk1.sgm.line-a.sgm-004');
  await c.close();
});

// PIN MOVED T4 (owner 22.11.2026): no switch on any tab — the element stays for the code, the page never shows it, no text tells the user to use it
test('T4 no plant-context switch on any tab', () => {
  execFileSync(process.execPath, [join(app, 'build.mjs')], { cwd: app, stdio: 'ignore' });
  const css = readFileSync(join(app, 'dist', 'style.css'), 'utf8');
  assert.match(css, /#claude-context-wrap \{ display: none !important; \}/);
  const html = readFileSync(join(app, 'dist', 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<label class="toggle ctx-switch[^]*?<\/label>/, '');
  assert.ok(!/Plant context for Claude/.test(html), 'no instruction names the switch');
});
