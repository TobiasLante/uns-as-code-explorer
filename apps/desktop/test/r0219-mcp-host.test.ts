// Desktop oracle 0.2.19 MCP host (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "ich würde gerne den mcp server 'offen' haben, wenn jemand die app startet … somit binden wir die user an die app (auch
// mit den Zugangsdaten)" · "der user startet die app, installiert das skill und claude mit dem skill verbindet sich 'automatisch' zum mcp
// server in der app" · "security/firewall kein thema, weil beide lokal beim user auf dem rechner laufen. das muss nicht über das Netzwerk
// erreichbar sein". The app serves the same read-only tools as apps/mcp over Streamable HTTP, on the loopback only, from ITS session and
// model (its broker connection and secrets stay in the app; Claude gets answers, never a credential).
//   H1 startMcpHost({ context, port, version }) from src/main/mcp-host.ts listens on 127.0.0.1 only (never 0.0.0.0 / ::) at path /mcp;
//      returns { port, close(), calls() }; port 0 = any free port (tests)
//   H2 an MCP client over Streamable HTTP lists the tools of apps/mcp createServer (resolve_name … model_sources, 10, all readOnlyHint) and
//      calls them on the context the app gives at that moment (context() is asked per call: a model loaded later is used at once)
//   H3 no model loaded (context() → undefined): every tool answers with an unknown "no model loaded in the Explorer — open the app and load
//      a model", never an error, never invented data
//   H4 a request whose Host header is not localhost / 127.0.0.1 (with the port) → 403, nothing executed (a web page reaching the loopback
//      by DNS rebinding); a request with an Origin header that is not http://localhost:<port> / http://127.0.0.1:<port> → 403
//   H5 calls(): the last tool calls, newest first, at most 50 — { at, tool, args } (arguments as given, never a result)
//   H6 the port in use: startMcpHost rejects with an error naming the port (the app shows it and keeps running)
//   H7 the plugin's MCP config (.mcp.json at the repo root, the plugin root) points to the app: one server "uns-explorer", type http,
//      url http://127.0.0.1:${UNS_EXPLORER_MCP_PORT:-38795}/mcp, no headers, no headersHelper, no command; DEFAULT_MCP_PORT = 38795 in
//      src/main/mcp-host.ts
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from 'node:http';
import { createServer as netServer } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { UnsContext } from '@uns-explorer/mcp';
import { startMcpHost, DEFAULT_MCP_PORT } from '../src/main/mcp-host.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const M = { branch: 'next', commit: 'f076f1a', standard: '7.3.0' };
const ans = (name: string, arg: unknown) => ({ result: { name, arg }, claims: [], unknown: [], model: M });
const fake = {
  resolveName: (n: string) => ans('resolveName', n), getElement: (n: string) => ans('getElement', n), joinedRecords: (n: string) => ans('joinedRecords', n),
  follow: (s: string, id: string) => ans('follow', [s, id]), activeLimits: (n: string) => ans('activeLimits', n), checkEdge: (a: string, t: string, b: string) => ans('checkEdge', [a, t, b]),
  recordHistory: async (s: string, id: string) => ans('recordHistory', [s, id]), orderContext: (o: string) => ans('orderContext', o), modelSources: (p: string) => ans('modelSources', p),
  fill: async () => [],
} as unknown as UnsContext;
let current: UnsContext | undefined;
const hosts: { close(): Promise<void> }[] = [];
after(async () => { for (const h of hosts) await h.close(); });

async function client(port: number) {
  const c = new Client({ name: 't', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  return c;
}
const text = (r: unknown) => JSON.parse(((r as { content: { text: string }[] }).content)[0]!.text) as { result?: unknown; unknown: { question: string; reason: string }[] };

test('H1/H2 loopback only, the tools of the app, the context asked per call', async () => {
  current = undefined;
  const h = await startMcpHost({ context: () => current, port: 0, version: 't' });
  hosts.push(h);
  assert.ok(h.port > 0);
  const c = await client(h.port);
  const { tools } = await c.listTools();
  // PIN MOVED plan_check, machine_signals (opt-b3, 19.11.2026; owner's list „vor dem nächsten Lauf“: Arbeitsplan prüfen, Maschinensignale
  // über die Modell-ID — MCP F15): both read only. PIN MOVED model_gaps (20.11.2026, F16, owner: ftlinx-01 zuerst melden)
  // PIN MOVED window_query (opt-b3, 20.11.2026, F22, owner decision „window questions summed in UNSaC central“): 13 → 14 tools, reads only
  assert.deepEqual(tools.map((t) => t.name).sort(), ['active_limits', 'check_edge', 'context_block', 'follow', 'get_element', 'joined_records', 'machine_signals', 'model_gaps', 'model_sources', 'order_context', 'plan_check', 'record_history', 'resolve_name', 'window_query', 'work_record']);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
  // H3 no model loaded
  const none = text(await c.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } }));
  assert.equal(none.result, undefined);
  assert.ok(none.unknown.some((u) => /no model loaded in the Explorer/i.test(u.reason)), JSON.stringify(none));
  // a model loaded later is used at once
  current = fake;
  const r = text(await c.callTool({ name: 'resolve_name', arguments: { name: 'sgm-04' } }));
  assert.deepEqual(r.result, { name: 'resolveName', arg: 'sgm-04' });
  await c.close();
});

test('H1 it does not listen on another interface', async () => {
  const h = await startMcpHost({ context: () => fake, port: 0, version: 't' });
  hosts.push(h);
  const { networkInterfaces } = await import('node:os');
  const other = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal)?.address;
  if (other === undefined) return;   // a host without a non-loopback IPv4: nothing to try
  await assert.rejects(new Promise((res, rej) => { const q = request({ host: other, port: h.port, path: '/mcp', method: 'POST', timeout: 2000 }, res); q.on('error', rej); q.on('timeout', () => q.destroy(new Error('timeout'))); q.end('{}'); }));
});

function raw(port: number, headers: Record<string, string>): Promise<number> {
  return new Promise((res, rej) => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '0' } } });
    const q = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (r) => { r.resume(); res(r.statusCode ?? 0); });
    q.on('error', rej); q.end(body);
  });
}

test('H4 a foreign Host or Origin is refused', async () => {
  const h = await startMcpHost({ context: () => fake, port: 0, version: 't' });
  hosts.push(h);
  assert.equal(await raw(h.port, { host: `evil.example:${h.port}` }), 403, 'DNS rebinding: another Host');
  assert.equal(await raw(h.port, { host: `127.0.0.1:${h.port}`, origin: 'https://evil.example' }), 403, 'a web page as Origin');
  assert.notEqual(await raw(h.port, { host: `localhost:${h.port}` }), 403, 'localhost is fine');
  assert.notEqual(await raw(h.port, { host: `127.0.0.1:${h.port}`, origin: `http://127.0.0.1:${h.port}` }), 403, 'its own origin is fine');
});

test('H5 the call log: newest first, at most 50, arguments only', async () => {
  const h = await startMcpHost({ context: () => fake, port: 0, version: 't' });
  hosts.push(h);
  const c = await client(h.port);
  for (let i = 0; i < 52; i++) await c.callTool({ name: 'resolve_name', arguments: { name: `m-${i}` } });
  await c.callTool({ name: 'order_context', arguments: { order: 'CO-1' } });
  const log = h.calls();
  assert.equal(log.length, 50);
  assert.deepEqual([log[0]!.tool, log[0]!.args], ['order_context', { order: 'CO-1' }]);
  assert.deepEqual(log[1]!.args, { name: 'm-51' });
  assert.ok(typeof log[0]!.at === 'number');
  assert.ok(!('result' in log[0]!), 'never a result');
  await c.close();
});

test('H6 the port in use: rejected, the port named', async () => {
  const blocker = netServer().listen(0, '127.0.0.1');
  await new Promise((r) => blocker.once('listening', r));
  const port = (blocker.address() as { port: number }).port;
  await assert.rejects(startMcpHost({ context: () => fake, port, version: 't' }), new RegExp(String(port)));
  blocker.close();
});

test('H7 the plugin connects to the app by itself: http on the loopback, no secret, no command', () => {
  assert.equal(DEFAULT_MCP_PORT, 38795);
  const cfg = JSON.parse(readFileSync(join(root, '.mcp.json'), 'utf8')) as { mcpServers: Record<string, Record<string, unknown>> };
  assert.deepEqual(Object.keys(cfg.mcpServers), ['uns-explorer']);
  assert.deepEqual(cfg.mcpServers['uns-explorer'], { type: 'http', url: 'http://127.0.0.1:${UNS_EXPLORER_MCP_PORT:-38795}/mcp' });
});
