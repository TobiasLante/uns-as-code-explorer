// Run both first loads the records of the question — whole systems of them, in no order of their ids — and then takes every record of the
// session in the index's order, and looks records up by their key. The index put the loaded records in order, and made its lists by key,
// each in one piece on that first read: with a quarter of a million records that froze the window for about a second on a slow computer.
//   O1 a comparison whose question loads a whole system never sorts that system's records in one piece, and exports every one of them
//   O2 the comparison's questions, asked first after the scan: no stall as long as half of the one-piece sort
//   O3 an order's context, asked first: no stall as long as half of making the lists by key in one piece
//   O4 the order made ahead is the order all() gives, also when records come, change and go, and when a reader does not wait
// O2 and O3 measure their limit on the computer the test runs on, so it means the same on a fast and on a slow one.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRecordIndex } from '@uns-explorer/records';
import { createUnsContext } from '@uns-explorer/mcp';
import { modelFixtureSkip } from '../../../test/model-fixture.ts';
import { compareQuestions } from '../src/main/compare.ts';
import { createHandlers } from '../src/main/handlers.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-qa631-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const START = Date.parse('2026-11-17T00:00:00Z');
/** the numbers 0 … n-1, each once, in no order (the step has no common divisor with n) */
const mixed = (i: number, n: number): number => (i * 100_003) % n;

// ---- O1: a comparison over the app's handlers, the broker gives the confirmations only when the question's records are loaded
const BRANCH = 'fixture-core640-9bc9622';
const CONFIRMATIONS = 'erp-bde-confirmations';
const LOADED = 30_000;
/** a sort of more records than this is no small piece of work any more */
const MOST_IN_ONE_SORT = 5000;
type Handlers = Record<string, (...a: unknown[]) => Promise<any>>;
const enc = new TextEncoder();

function broker(): unknown {
  const recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { subject: string; time: string; data: string });
  let on: (m: unknown) => void = () => undefined;
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(f: (m: unknown) => void) { on = f; for (const x of recorded) on({ topic: x.subject, payload: enc.encode(x.data), receivedAt: Date.parse(x.time) }); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async readNewest(filter: string) {
      if (!filter.split('.').includes(CONFIRMATIONS)) return { subjects: 0, read: 0, complete: true };
      for (let i = 0; i < LOADED; i++) {
        const id = `C-${String(mixed(i, LOADED)).padStart(6, '0')}`;
        const data = { confirmation_no: id, production_order_no: `CO-${i % 900}`, good_qty: i % 40 };
        on({ topic: `business.factory.werk1.BdeConfirmation.${CONFIRMATIONS}.created.${id}`, receivedAt: START + i, payload: enc.encode(JSON.stringify({ data, entity: 'BdeConfirmation', eventType: 'created', id })) });
      }
      return { subjects: LOADED, read: LOADED, complete: true };
    },
    async close() {},
  };
}
async function app(): Promise<Handlers> {
  const model = join(dir, 'model');
  execFileSync('git', ['init', '-q', model]);
  execFileSync('git', ['-C', model, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', model, 'checkout', '-q', BRANCH]);
  const claudeDir = join(dir, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  mkdirSync(join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  const claude = join(dir, 'claude');
  writeFileSync(claude, `#!${process.execPath}\nprocess.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: 'ok' }) + '\\n'); });\n`);
  chmodSync(claude, 0o755);
  const h = createHandlers({ claude: { find: () => claude, spawn, workDir: join(dir, 'work') }, claudeDir, connectorFor: () => broker() } as never) as unknown as Handlers;
  assert.equal((await h['useModel']!(model, BRANCH, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  return h;
}
/** the most records of the index that one call of sort() got while `run` ran */
async function mostSortedAtOnce(run: () => Promise<void>): Promise<number> {
  const real = Array.prototype.sort;
  let most = 0;
  Array.prototype.sort = function (this: unknown[], by?: (a: any, b: any) => number) {
    const x = this[0] as { sourceId?: unknown; keyValue?: unknown } | undefined;
    if (typeof x === 'object' && x !== null && x.sourceId !== undefined && x.keyValue !== undefined) most = Math.max(most, this.length);
    return real.call(this, by);
  } as typeof real;
  try { await run(); } finally { Array.prototype.sort = real; }
  return most;
}

test(`O1 a comparison that loads ${LOADED} records of a system never sorts them in one piece`, { timeout: 300_000, skip: modelFixtureSkip }, async () => {
  const h = await app();
  const question = (await h['compareQuestions']!() as { id: string; en: string }[]).find((x) => x.id === '8d');
  assert.ok(question !== undefined, 'the recording holds an order for the 8D question');
  let started: { ok: boolean; message?: string } | undefined;
  const most = await mostSortedAtOnce(async () => { started = await h['compareStart']!(question.en); });
  assert.equal(started?.ok, true, JSON.stringify(started));
  const state = await h['compareState']!() as { inputs?: { plant: { name: string; rows: number }[] } };
  const rows = state.inputs?.plant.find((f) => f.name === `${CONFIRMATIONS}.csv`)?.rows ?? 0;
  await h['compareStop']!();
  await h['disconnect']!();
  assert.ok(rows >= LOADED, `${rows} confirmations exported, ${LOADED} loaded`);
  assert.ok(most <= MOST_IN_ONE_SORT, `${most} records sorted in one piece`);
});

// ---- O2, O3: the index alone, with as many records as a plant's day
const RECORDS = 260_000;
const ROUNDS = 3;
const ORDER = 'ORD-1';
const model = {
  tag: { name: 't', commit: '0000000' }, problems: [], files: [],
  convention: { json: { worlds: { it: { categories: ['mes'] } } } },
  contract: { json: { nodes: { ProductionOrder: { profile: 'order', key: 'order_no' }, Confirmation: { profile: 'confirmation', key: 'confirmation_no' } }, edges: [] } },
  profiles: [{ profileId: 'order', path: 'order.json', properties: [], json: { category: 'mes' } }, { profileId: 'confirmation', path: 'confirmation.json', properties: [], json: { category: 'mes' } }],
  sites: [{ name: 'plant', instances: [], files: [], sources: [
    { sourceId: 'orders', path: 'orders.json', json: { profileRef: 'order' } }, { sourceId: 'confirmations', path: 'confirmations.json', json: { profileRef: 'confirmation' } }] }],
} as never;
type Index = ReturnType<typeof createRecordIndex>;
const put = (index: Index, sourceId: string, id: string, data: Record<string, unknown>, at: number, eventType = 'created'): void => { index.add({ topic: `t.${sourceId}.${id}`, sourceId, id, eventType, receivedAt: at, value: { data } } as never); };
function filled(): Index {
  const index = createRecordIndex(model, 'plant');
  put(index, 'orders', ORDER, { order_no: ORDER }, START);
  for (let i = 0; i < RECORDS; i++) { const id = `C-${String(mixed(i, RECORDS)).padStart(7, '0')}`; put(index, 'confirmations', id, { confirmation_no: id, good_qty: i % 40 }, START + i); }
  return index;
}
const sessionOf = (index: Index) => ({ records: () => index, topics: () => [], model: () => ({ model, site: 'plant', patterns: [] }), loadRecords: async () => 0 }) as never;
const timed = (f: () => unknown): number => { const t0 = performance.now(); f(); return performance.now() - t0; };
async function longestStall(run: () => Promise<unknown>): Promise<number> {
  let max = 0, last = performance.now();
  const tick = setInterval(() => { const now = performance.now(); max = Math.max(max, now - last - 10); last = now; }, 10);
  try { await run(); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
  return max;
}
/** the shortest of some rounds, each on an index no one has read yet: what the code does is there every time, a pause of the computer is not */
async function least(measure: (index: Index) => number | Promise<number>): Promise<number> {
  let min = Infinity;
  for (let i = 0; i < ROUNDS; i++) min = Math.min(min, await measure(filled()));
  return min;
}

test(`O2 the questions, asked first after ${RECORDS} records came, never hold the app as long as half of their sort in one piece`, { timeout: 300_000 }, async (t) => {
  const whole = await least((index) => timed(() => index.all()));
  const stall = await least((index) => longestStall(() => compareQuestions(sessionOf(index), model, 'plant')));
  const message = `longest stall ${Math.round(stall)} ms, the sort in one piece ${Math.round(whole)} ms`;
  t.diagnostic(message);
  assert.ok(stall < whole / 2, message);
});

test(`O3 an order's context, asked first over ${RECORDS} records, never holds the app as long as half of the lists by key in one piece`, { timeout: 300_000 }, async (t) => {
  const whole = await least((index) => { index.all(); return timed(() => index.withKey!(ORDER)); });
  const stall = await least((index) => {
    index.all();
    const context = createUnsContext(sessionOf(index), { branch: 't', commit: '0', standard: '' });
    return longestStall(async () => { assert.equal((await context.orderContextAsync!(ORDER)).result !== undefined, true, 'the order is found'); });
  });
  const message = `longest stall ${Math.round(stall)} ms, the lists in one piece ${Math.round(whole)} ms`;
  t.diagnostic(message);
  assert.ok(stall < whole / 2, message);
});

test('O4 the order made ahead is the order all() gives, with records that come, change and go meanwhile', { timeout: 300_000 }, async () => {
  const index = filled();
  const held = new Map(index.all().map((r) => [`${r.sourceId}/${r.id}`, r.receivedAt]));
  const expected = (): string[] => [...held].map(([k, at]) => `${k} ${at}`).sort();
  const given = (): string[] => index.all().map((r) => `${r.sourceId}/${r.id} ${r.receivedAt}`);
  const at = (i: number): number => START + RECORDS + i;
  const change = (i: number): void => {
    const known = `C-${String(mixed(i, RECORDS)).padStart(7, '0')}`, fresh = `N-${mixed(i, 9973)}`;
    if (i % 3 === 0) { put(index, 'confirmations', known, {}, at(i), 'deleted'); held.delete(`confirmations/${known}`); return; }
    const id = i % 3 === 1 ? known : fresh;
    put(index, 'confirmations', id, { confirmation_no: id }, at(i)); held.set(`confirmations/${id}`, at(i));
  };
  let n = 0;
  for (const readerWaits of [true, false]) {
    for (let i = 0; i < 40_000; i++) change(n++);
    const made = index.settle?.();
    // the records do not stop while the order is made
    for (let turn = 0; turn < 5; turn++) { for (let i = 0; i < 400; i++) change(n++); await new Promise((ok) => setImmediate(ok)); }
    if (!readerWaits) assert.deepEqual(given(), expected(), 'a reader that does not wait');
    for (let i = 0; i < 400; i++) change(n++);
    await made;
    assert.deepEqual(given(), expected(), readerWaits ? 'after the order was made' : 'after a reader made it');
  }
});
