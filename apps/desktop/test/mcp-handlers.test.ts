// 0.2.19 (18.11.2026): the MCP host wired into the app's handlers — it starts with them, answers "no model loaded" until the app loads one,
// then answers from the app's own model at once (no broker of its own); the tab's status, try and switch.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHandlers } from '../src/main/handlers.ts';
import type { McpStatus } from '../src/main/api.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-handlers-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('the host starts with the app, answers from the model the app loads, the tab switches it off', async () => {
  const h = createHandlers({ appVersion: 't', mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 } });
  const st = await h.mcpStatus();
  assert.equal(st.running, true, st.error);
  assert.ok(st.port > 0);
  assert.equal(st.model, undefined);
  assert.equal(st.broker, undefined);
  const none = await h.mcpTry('resolve_name', { name: 'sgm-04' }) as { unknown: { reason: string }[] };
  assert.match(none.unknown[0]!.reason, /no model loaded in the Explorer/);
  // PIN MOVED plan_check, machine_signals (opt-b3, 19.11.2026, MCP F15, owner's list): 10 → 12 → 13 tools (model_gaps, F16)
  // PIN MOVED window_query (opt-b3, 20.11.2026, F22, owner decision „window questions summed in UNSaC central“): 13 → 14 tools, reads only
  assert.equal((await h.mcpTools()).length, 15);

  const c = new Client({ name: 't', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${st.port}/mcp`)));
  assert.equal((await h.useModel(dir, 'fixture-core630-66e00d7', '')).ok, true);
  const r = await c.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } });
  const a = JSON.parse((r.content as { text: string }[])[0]!.text) as { result: { id: string }; model: { commit: string } };
  assert.equal(a.result.id, 'sgm-004', 'the model loaded after the start is used at once');
  assert.equal(a.model.commit, '66e00d7');
  await c.close();
  const st2 = await h.mcpStatus();
  assert.deepEqual(st2.model, { source: dir, ref: 'fixture-core630-66e00d7', commit: '66e00d7', site: 'werk1' });
  assert.deepEqual(st2.calls.map((x) => [x.tool, x.args]), [['resolve_name', { name: 'sgm-04' }]]);
  assert.equal(((await h.mcpTry('resolve_name', { name: 'sgm-04' })) as { result: { id: string } }).result.id, 'sgm-004');

  const off = await h.setMcp({ enabled: false, port: st.port }) as McpStatus;
  assert.equal(off.running, false);
  assert.equal(off.enabled, false);
  assert.deepEqual((await h.setMcp({ enabled: true, port: 70000 })), { error: '70000 is no port (1–65535)' });
});

test('without the port (tests, the tablet): not available, nothing listens', async () => {
  const st = await createHandlers().mcpStatus();
  assert.equal(st.available, false);
  assert.equal(st.running, false);
});
