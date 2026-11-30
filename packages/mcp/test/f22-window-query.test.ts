// MCP oracle 0.2.22 F22 "figures over a time window come from UNSaC, summed where the data is" (opt-b3, 20.11.2026) — written BEFORE the
// code; never edit it to make it pass. Owner 20.11. ~14:00Z: „ich will kein workaroud sondern etwas robustes finktioerendes für alle frage
// die da kommen kömnen“ + decision „Yes, build it that way“: questions over a window (morning report, downtime, throughput, trend) are
// summed by UNSaC central (opt-81 0.7.7, request/reply unsac.query.window, contract 20.11.), the Explorer fetches the result — never raw
// records into the desktop process.
//   W1 window_query passes the request to the window port and returns the groups with their sums and units; a claim names the class, the
//      window, the time attribute, the zone and how many records UNSaC scanned
//   W2 complete false: the result stays, an unknown carries the reply's notes ("not complete")
//   W3 a rejection ({ error, why }): no result, an unknown with the why
//   W4 no port, or { unavailable }: an unknown that the window query is not available on this broker (UNSaC 0.7.7) — no figure
//   W5 the MCP server lists window_query
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';

const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
const REF = { branch: 'x', commit: 'x', standard: '' };
const REQ = { class: 'BdeConfirmation', from: '2026-11-20T00:00:00Z', to: '2026-11-20T12:00:00Z', sum: ['good_qty'], groupBy: ['@day:actual_end_time'] };
const REPLY = { class: 'BdeConfirmation', from: REQ.from, to: REQ.to, time: 'actual_end_time', zone: 'Europe/Berlin', groups: [{ key: { '@day:actual_end_time': '2026-11-20' }, count: 812, sums: { good_qty: { value: 124337, unit: 'C62' } } }], complete: true, scanned: 812, ms: 40, asOf: '2026-11-20T12:00:05Z', source: 'stream', notes: [] };
type Opts = Parameters<typeof createUnsContext>[2];
const ctx = (port: unknown) => createUnsContext(s, REF, { window: port } as Opts);

test('W1 the groups from UNSaC, said where they come from', async () => {
  let asked: unknown;
  const a = await ctx(async (r: unknown) => { asked = r; return REPLY; }).windowQuery!(REQ);
  // A new window also asks UNSaC for its longest scan budget, because the fixed 20 s budget cut a multi-day window in half; the request
  // itself is passed on unchanged
  assert.deepEqual(asked, { ...REQ, budgetMs: 120000 });
  assert.deepEqual(a.result?.groups, REPLY.groups);
  const c = a.claims.find((x) => /BdeConfirmation/.test(x.statement) && x.statement.includes(REQ.from) && x.statement.includes(REQ.to));
  assert.ok(c, JSON.stringify(a.claims));
  for (const w of ['actual_end_time', 'Europe/Berlin', '812']) assert.ok(c!.statement.includes(w), `${w} in ${c!.statement}`);
  assert.equal(a.unknown.length, 0);
});

test('W2 not complete', async () => {
  const a = await ctx(async () => ({ ...REPLY, complete: false, notes: ['the stream holds the window from 2026-11-20T03:00:00Z only'] })).windowQuery!(REQ);
  assert.ok(a.result !== undefined);
  assert.ok(a.unknown.some((u) => /not complete/i.test(u.reason) && u.reason.includes('03:00:00Z')), JSON.stringify(a.unknown));
});

test('W3 a rejection', async () => {
  const a = await ctx(async () => ({ error: 'bad request', why: 'scrap is not a numeric attribute of BdeConfirmation' })).windowQuery!({ ...REQ, sum: ['scrap'] });
  assert.equal(a.result, undefined);
  assert.ok(a.unknown.some((u) => u.reason.includes('scrap is not a numeric attribute')), JSON.stringify(a.unknown));
});

test('W4 not available', async () => {
  for (const port of [undefined, async () => ({ unavailable: 'no responder' })]) {
    const a = await ctx(port).windowQuery!(REQ);
    assert.equal(a.result, undefined);
    assert.ok(a.unknown.some((u) => /not available/i.test(u.reason) && /0\.7\.7/.test(u.reason)), JSON.stringify(a.unknown));
  }
});

test('W5 the server lists window_query', async () => {
  // oracle fix before green (opt-b3): the first version tangled in an unused import — the registered tools of the server, nothing else
  const { createServer } = await import('../src/server.ts');
  const srv = createServer(() => undefined, '0') as unknown as { _registeredTools?: Record<string, unknown> };
  assert.ok(Object.keys(srv._registeredTools ?? {}).includes('window_query'), Object.keys(srv._registeredTools ?? {}).join(' '));
});

// W6 paging (opt-81 20.11. contract) — written BEFORE the code: window_query with `cursor` sends { cursor } alone; the answer carries
// groupsTotal, page and next; a claim says which page of how many groups
test('W6 a page by cursor', async () => {
  let asked: unknown;
  const a = await ctx(async (r: unknown) => { asked = r; return { ...REPLY, groupsTotal: 1846, page: { offset: 1000, count: 846 }, next: null }; }).windowQuery!({ cursor: 'c1' });
  assert.deepEqual(asked, { cursor: 'c1' });
  assert.equal((a.result as unknown as { groupsTotal: number }).groupsTotal, 1846);
  // oracle fix before green (opt-b3): the page is said 1-based (groups 1001–1846) — the offset 1000 is the 1001st group
  assert.ok(a.claims.some((c) => /1846/.test(c.statement) && /1001/.test(c.statement)), JSON.stringify(a.claims));
});
