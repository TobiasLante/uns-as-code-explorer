// While both answers are written, the session with the plant context asks the app's MCP server for the records joined to a machine
// (joined_records, and context_block, which holds them too). The server runs in the app's main process, and the tool did all its work in one
// piece: it put the records that had just been read from the broker in order, went over every record of the session, and sorted the machine's
// own ones. With a quarter of a million records that froze the window for up to a second on a slow computer.
//   J1 neither tool sorts the records in one piece, not those of the session and not those of the machine
//   J2 neither tool, asked first, holds the app as long as half of the same work in one piece (measured on the computer the test runs on)
//   J3 the answer is the one the work in one piece gives, also when records come while it is made
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createUnsContext } from '@uns-explorer/mcp';
import type { UnsContext } from '@uns-explorer/mcp';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { createRecordIndex } from '@uns-explorer/records';
import { callTool } from '../src/main/mcp-host.ts';

const START = Date.parse('2026-11-17T00:00:00Z');
/** a sort of more records than this is no small piece of work any more */
const MOST_IN_ONE_SORT = 5000;
const MACHINES = 4;
const machine = (i: number): string => `press-${i % MACHINES}`;
const edge = { type: 'ACTUAL_EQUIPMENT', fkColumn: 'machine', targetIdProp: 'element_id' };
const model = {
  tag: { name: 't', commit: '0000000' }, problems: [], files: [],
  convention: { json: { worlds: { it: { categories: ['mes'] } } } },
  contract: { json: { nodes: { Machine: { profile: 'machine', key: 'element_id' }, Confirmation: { profile: 'confirmation', key: 'confirmation_no' } }, edges: [{ type: edge.type, from: 'Confirmation', to: ['Machine'] }] } },
  profiles: [
    { profileId: 'machine', path: 'machine.json', properties: [], json: { kgNodeLabel: 'Machine' } },
    { profileId: 'confirmation', path: 'confirmation.json', properties: [{ name: 'shift', enum: ['EARLY', 'LATE'] }], json: { category: 'mes', kgNodeLabel: 'Confirmation' } },
  ],
  sites: [{ name: 'plant', files: [],
    instances: [{ id: 'plant', code: 'plant', partOf: null }, ...Array.from({ length: MACHINES }, (_, i) => ({ id: machine(i), code: machine(i), class: 'Machine', partOf: 'plant' }))],
    sources: [{ sourceId: 'confirmations', path: 'confirmations.json', json: { profileRef: 'confirmation', columnMappings: [{ column: 'machine', smAttribute: 'machine_ref' }], edges: [edge] } }] }],
} as never;

type Index = ReturnType<typeof createRecordIndex>;
/** the numbers 0 … n-1, each once, in no order (the step has no common divisor with n) */
const mixed = (i: number, n: number): number => (i * 100_003) % n;
function come(index: Index, from: number, many: number): void {
  for (let i = from; i < from + many; i++) {
    const id = `C-${String(mixed(i, 999_983)).padStart(7, '0')}`;
    // the envelope names the site, as a hub stamps the business records: the machine is found by the record's own field
    index.add({ topic: `t.confirmations.${id}`, sourceId: 'confirmations', id, eventType: 'created', receivedAt: START + mixed(i, 999_983),
      value: { element_id: 'plant', data: { confirmation_no: id, machine_ref: machine(i), shift: i % 3 === 0 ? 'EARLY' : 'LATE' } } } as never);
  }
}
/** a session whose records no one has read yet, and the context the app's MCP server answers from */
function plant(records: number): { index: Index; ctx: UnsContext } {
  const s = createSession({ connector: {} as never, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'plant');
  const index = createRecordIndex(model, 'plant');
  come(index, 0, records);
  return { index, ctx: createUnsContext({ ...s, records: () => index } as Session, { branch: 't', commit: '0', standard: '' }) };
}
type Joined = { result?: { groups: { count: number; values: unknown; records: { id: string }[] }[] } };
/** the joined records in the answer of either tool */
const TOOLS: [string, (a: any) => Joined['result']][] = [['joined_records', (a) => a.result], ['context_block', (a) => a.result.joined]];
const ask = (ctx: UnsContext, tool: string): Promise<unknown> => callTool(() => ctx, 't', tool, { element: machine(0) });

/** the most records that one call of sort() got while `run` ran */
async function mostSortedAtOnce(run: () => Promise<unknown>): Promise<number> {
  const real = Array.prototype.sort;
  let most = 0;
  Array.prototype.sort = function (this: unknown[], by?: (a: any, b: any) => number) {
    const x = this[0] as { sourceId?: unknown; id?: unknown } | undefined;
    if (typeof x === 'object' && x !== null && x.sourceId !== undefined && x.id !== undefined) most = Math.max(most, this.length);
    return real.call(this, by);
  } as typeof real;
  try { await run(); } finally { Array.prototype.sort = real; }
  return most;
}

const SOME = 40_000;
for (const [tool, joinedOf] of TOOLS) test(`J1 ${tool} over ${SOME} records that just came never sorts them in one piece`, { timeout: 300_000 }, async () => {
  const { ctx } = plant(SOME);
  let answer: unknown;
  const most = await mostSortedAtOnce(async () => { answer = await ask(ctx, tool); });
  assert.equal(joinedOf(answer)?.groups[0]?.count, SOME / MACHINES, 'the records of the machine are joined');
  assert.ok(most <= MOST_IN_ONE_SORT, `${most} records sorted in one piece`);
});

// ---- J2: as many records as a plant's broker holds
const MANY = 260_000;
const ROUNDS = 3;
async function longestStall(run: () => Promise<unknown>): Promise<number> {
  let max = 0, last = performance.now();
  const tick = setInterval(() => { const now = performance.now(); max = Math.max(max, now - last - 10); last = now; }, 10);
  try { await run(); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
  return max;
}
for (const [tool] of TOOLS) test(`J2 ${tool}, asked first after ${MANY} records came, never holds the app as long as half of the work in one piece`, { timeout: 300_000 }, async (t) => {
  // the tool once on a small plant: loading its schemas for the first time is no work on the records
  await ask(plant(10).ctx, tool);
  // the shortest of some rounds, each on records no one has read yet: what the code does is there every time, a pause of the computer is not
  let whole = Infinity, stall = Infinity;
  for (let i = 0; i < ROUNDS; i++) {
    const inOnePiece = plant(MANY).ctx, t0 = performance.now();
    inOnePiece.joinedRecords(machine(0));
    whole = Math.min(whole, performance.now() - t0);
    const { ctx } = plant(MANY);
    stall = Math.min(stall, await longestStall(() => ask(ctx, tool)));
  }
  const message = `longest stall ${Math.round(stall)} ms, the work in one piece ${Math.round(whole)} ms`;
  t.diagnostic(message);
  assert.ok(stall < whole / 2, message);
});

for (const [tool, joinedOf] of TOOLS) test(`J3 ${tool} gives the answer of the work in one piece, also while records come`, { timeout: 300_000 }, async () => {
  const { index, ctx } = plant(SOME);
  const expected = (): unknown => JSON.parse(JSON.stringify(ctx.joinedRecords(machine(0)).result));
  assert.deepEqual(joinedOf(await ask(ctx, tool)), expected());
  // the broker goes on sending while the answer is made: the answer holds the records of one moment, every one of them once
  come(index, SOME, SOME);
  const made = ask(ctx, tool);
  let sent = 2 * SOME;
  for (let turn = 0; turn < 5; turn++) { come(index, sent, 400); sent += 400; await new Promise((ok) => setImmediate(ok)); }
  const during = joinedOf(await made)!.groups[0]!;
  assert.ok(during.count >= (2 * SOME) / MACHINES && during.count <= sent / MACHINES, `${during.count} records joined of ${sent / MACHINES}`);
  assert.equal(new Set(during.records.map((r) => r.id)).size, during.records.length);
  assert.deepEqual(joinedOf(await ask(ctx, tool)), expected(), 'asked again with the records that came');
});
