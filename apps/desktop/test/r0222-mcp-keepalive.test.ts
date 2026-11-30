// opt-b3 24.11.2026, own CfM run on PROD 23.11. (NCR question): Claude Code's work_record call ended "ECONNRESET: The socket connection
// was closed unexpectedly". Node closes an idle kept-alive socket after 5 s; a client that thinks longer between two calls reuses a socket
// the host has just closed. K1: a kept-alive connection idle for 6 s still carries the next request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Agent, request } from 'node:http';
import type { UnsContext } from '@uns-explorer/mcp';
import { startMcpHost } from '../src/main/mcp-host.ts';

const post = (agent: Agent, port: number) => new Promise<{ status: number; socket: unknown }>((res, rej) => {
  const r = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', agent, headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (m) => { m.resume(); m.on('end', () => res({ status: m.statusCode ?? 0, socket: r.socket })); });
  r.on('error', rej);
  r.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
});

test('K1 an idle kept-alive connection outlives a 6 s think: the next call goes over the same socket', async () => {
  const host = await startMcpHost({ context: () => undefined as UnsContext | undefined, port: 0, version: 't' });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const a = await post(agent, host.port);
    assert.equal(a.status, 200);
    await new Promise((r) => setTimeout(r, 6000));
    const b = await post(agent, host.port);
    assert.equal(b.status, 200);
    assert.equal(b.socket, a.socket, 'the same socket, not closed by the host in between');
  } finally { agent.destroy(); await host.close(); }
});
