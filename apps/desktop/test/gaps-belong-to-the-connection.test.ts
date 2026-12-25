// The model gaps are computed once for a while and shared by the Gaps tab and Claude's model_gaps. What was computed for one broker
// connection or model must never be given out after a reconnect or for another model.
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandlers } from '../src/main/handlers.ts';
import { callTool, listTools, startMcpHost } from '../src/main/mcp-host.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const BR = 'fixture-core640-9bc9622';
const dir = mkdtempSync(join(tmpdir(), 'ux-gaps-conn-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;

/** a broker that carries one topic the model does not know, named after the broker */
const broker = (name: string) => ({
  kind: 'nats', async connect() {}, async close() {},
  async subscribeAll(on: (m: unknown) => void) { on({ topic: `zz_only_on_${name}.x`, payload: new TextEncoder().encode('{"value":1}'), receivedAt: Date.now() }); },
  info: () => ({ kind: 'nats', url: `nats://${name}.example:4222`, streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
});

test('after a reconnect to another broker neither the Gaps tab nor model_gaps gives the gaps of the one before', async () => {
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  let name = 'first';
  const h = createHandlers({ appVersion: 't', mcp: { start: startMcpHost, call: callTool, tools: listTools, defaultPort: 0 }, connectorFor: () => broker(name) } as never) as unknown as H;
  await h['setClaudeContext']!(true);
  assert.equal((await h['useModel']!(dir, BR, 'werk1')).ok, true);
  const seen = async (what: 'tool' | 'tab') => JSON.stringify(what === 'tool' ? await h['mcpTry']!('model_gaps', {}) : await h['gaps']!());
  const open = async () => assert.equal((await h['connect']!({ kind: 'nats', url: `nats://${name}.example:4222` })).ok, true);
  await open();
  for (const w of ['tool', 'tab'] as const) assert.match(await seen(w), /first\.example/, w);
  await h['disconnect']!();
  name = 'second';
  await open();
  for (const w of ['tool', 'tab'] as const) {
    const s = await seen(w);
    assert.match(s, /second\.example/, w);
    assert.doesNotMatch(s, /first\.example/, w);
  }
  await h['disconnect']!();
  await h['setMcp']!({ enabled: false, port: 1 });
});
