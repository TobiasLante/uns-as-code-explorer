// MCP server oracle 0.2.19 F5 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// See packages/mcp/test/f5-fill.test.ts. The server awaits the context's fill before it answers a record tool, and the fill's unknowns are
// part of that answer:
//   S1 order_context → fill('orderContext', { order }); follow → fill('follow', { sourceId, id }); joined_records and context_block →
//      fill('joinedRecords', { element }) — each BEFORE the tool's own call
//   S2 the fill's unknowns are appended to the answer's unknown (the tool's own unknowns stay)
//   S3 resolve_name, get_element, active_limits, check_edge, record_history never fill
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { UnsContext } from '@uns-explorer/mcp';
import { createServer } from '../src/server.ts';

const M = { branch: 'b', commit: 'c', standard: '7.3.0' };
const log: string[] = [];
const ans = (name: string) => { log.push(`call ${name}`); return { result: {}, claims: [], unknown: [{ question: name, reason: 'own' }], model: M }; };
const ctx = {
  resolveName: () => ans('resolveName'), getElement: () => ans('getElement'), joinedRecords: () => ans('joinedRecords'), follow: () => ans('follow'),
  activeLimits: () => ans('activeLimits'), checkEdge: () => ans('checkEdge'), recordHistory: async () => ans('recordHistory'), orderContext: () => ans('orderContext'),
  fill: async (tool: string, args: Record<string, unknown>) => { log.push(`fill ${tool} ${JSON.stringify(args)}`); return [{ question: `fill ${tool}`, reason: 'source x: read 1 of 2 records (the newest)' }]; },
} as unknown as UnsContext;

async function call(name: string, args: Record<string, unknown>) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createServer(ctx, 't');
  await server.connect(a);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(b);
  log.length = 0;
  const r = await client.callTool({ name, arguments: args });
  await client.close();
  return JSON.parse((r.content as { text: string }[])[0]!.text) as { unknown: { question: string; reason: string }[] };
}

test('S1/S2 order_context fills first, the fill unknown joins the answer', async () => {
  const a = await call('order_context', { order: 'CO-1' });
  assert.deepEqual(log, ['fill orderContext {"order":"CO-1"}', 'call orderContext']);
  assert.ok(a.unknown.some((u) => u.reason === 'own') && a.unknown.some((u) => /read 1 of 2/.test(u.reason)), JSON.stringify(a.unknown));
});

test('S1 follow and joined_records fill first', async () => {
  await call('follow', { sourceId: 'erp-production-orders', id: 'CO-1' });
  assert.deepEqual(log, ['fill follow {"sourceId":"erp-production-orders","id":"CO-1"}', 'call follow']);
  const j = await call('joined_records', { element: 'sgm-005' });
  assert.deepEqual(log, ['fill joinedRecords {"element":"sgm-005"}', 'call joinedRecords']);
  assert.ok(j.unknown.some((u) => /read 1 of 2/.test(u.reason)));
});

test('S3 tools without records never fill', async () => {
  for (const [n, a] of [['resolve_name', { name: 'sgm-04' }], ['get_element', { element: 'sgm-004' }], ['check_edge', { from: 'Machine', type: 'PART_OF', to: 'WorkCenter' }], ['record_history', { sourceId: 's', id: 'i' }]] as const) {
    await call(n, a);
    assert.ok(!log.some((l) => l.startsWith('fill')), `${n}: ${JSON.stringify(log)}`);
  }
});
