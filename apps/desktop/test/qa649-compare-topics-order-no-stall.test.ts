// A comparison starts with its questions, and they read every topic of the session in the order of the names. The broker sends the topics in
// no such order, and the session put all of them in order in one piece on that first read: with ~300 k topics that froze the window for over
// a second. The systems' exports, the files for Claude for Manufacturing and the model's gaps read the topics the same way.
//   S1 whichever part of a comparison reads the topics first: they are never sorted in one piece
//   S2 the same for the app's own gaps, which are made while a comparison prepares
//   S3 the questions, asked first: no stall as long as half of the sort in one piece (measured on the computer the test runs on)
//   S4 the order made ahead is the order topics() gives, also with topics that come meanwhile and with a reader that does not wait
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { modelFixtureSkip } from '../../../test/model-fixture.ts';
import { cfmBridgeFiles } from '../src/main/cfm-bridge.ts';
import { compareQuestions, systemExports } from '../src/main/compare.ts';
import { createHandlers } from '../src/main/handlers.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-qa649-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const BRANCH = 'fixture-core640-9bc9622';
const START = Date.parse('2026-11-17T00:00:00Z');
const TOPICS = 40_000;
/** a sort of more topics than this is no small piece of work any more */
const MOST_IN_ONE_SORT = 5000;
const payload = new TextEncoder().encode('{"value":1}');
const model = {
  tag: { name: 't', commit: '0000000' }, problems: [], files: [], profiles: [],
  convention: { json: {} }, contract: { json: { nodes: {}, edges: [] } }, sites: [{ name: 'plant', instances: [], files: [], sources: [] }],
} as never;

/** the numbers 0 … n-1, each once, in no order (the step has no common divisor with n) */
const mixed = (i: number, n: number): number => (i * 100_003) % n;
const topicOf = (i: number, n: number): string => `factory.plant.area.line.machine.Class.event.Signal_${String(mixed(i, n)).padStart(7, '0')}`;
function filled(n: number): Session {
  const s = createSession({ connector: {} as never, decoders: [jsonDecoder], separator: '.' });
  for (let i = 0; i < n; i++) s.ingest({ topic: topicOf(i, n), payload, receivedAt: START + i });
  return s;
}
/** the most topics of the session that one call of sort() got while `run` ran */
async function mostSortedAtOnce(run: () => Promise<unknown>): Promise<number> {
  const real = Array.prototype.sort;
  let most = 0;
  Array.prototype.sort = function (this: unknown[], by?: (a: any, b: any) => number) {
    const x = this[0] as { topic?: unknown; node?: unknown } | undefined;
    if (typeof x === 'object' && x !== null && x.topic !== undefined && x.node !== undefined) most = Math.max(most, this.length);
    return real.call(this, by);
  } as typeof real;
  try { await run(); } finally { Array.prototype.sort = real; }
  return most;
}

const PARTS: [string, (s: Session) => Promise<unknown>][] = [
  ['the questions', (s) => compareQuestions(s, model, 'plant')],
  ['the exports of the systems', (s) => systemExports(s, model, 'plant')],
  ['the files for Claude for Manufacturing', (s) => cfmBridgeFiles(s, model, 'plant', () => undefined)],
];
for (const [name, run] of PARTS) test(`S1 ${name}, read first over ${TOPICS} topics, never sort them in one piece`, { timeout: 300_000 }, async () => {
  const s = filled(TOPICS);
  const first = await mostSortedAtOnce(() => run(s));
  assert.ok(first <= MOST_IN_ONE_SORT, `${first} topics sorted in one piece`);
  // the broker goes on sending: many new topics are no reason for one long sort either
  for (let i = 0; i < TOPICS; i++) s.ingest({ topic: `more.${topicOf(i, TOPICS)}`, payload, receivedAt: START + i });
  const again = await mostSortedAtOnce(() => run(s));
  assert.ok(again <= MOST_IN_ONE_SORT, `${again} new topics sorted in one piece`);
});

test(`S2 the gaps of the model over ${TOPICS} topics never sort them in one piece`, { timeout: 300_000, skip: modelFixtureSkip }, async () => {
  const repo = join(dir, 'model');
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', repo, 'checkout', '-q', BRANCH]);
  const broker = {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) { for (let i = 0; i < TOPICS; i++) on({ topic: topicOf(i, TOPICS), payload, receivedAt: START + i }); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async close() {},
  };
  const h = createHandlers({ connectorFor: () => broker } as never) as unknown as Record<string, (...a: unknown[]) => Promise<any>>;
  assert.equal((await h['useModel']!(repo, BRANCH, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  let gaps: unknown[] = [];
  const most = await mostSortedAtOnce(async () => { gaps = await h['gaps']!(); });
  await h['disconnect']!();
  assert.ok(gaps.length > 0, 'the gaps were made');
  assert.ok(most <= MOST_IN_ONE_SORT, `${most} topics sorted in one piece`);
});

// ---- S3: as many topics as a plant's broker holds
const MANY = 200_000;
const ROUNDS = 3;
async function longestStall(run: () => Promise<unknown>): Promise<number> {
  let max = 0, last = performance.now();
  const tick = setInterval(() => { const now = performance.now(); max = Math.max(max, now - last - 10); last = now; }, 10);
  try { await run(); await new Promise((ok) => setTimeout(ok, 30)); } finally { clearInterval(tick); }
  return max;
}
test(`S3 the questions, asked first after ${MANY} topics came, never hold the app as long as half of their sort in one piece`, { timeout: 300_000 }, async (t) => {
  // the shortest of some rounds, each on a session no one has read yet: what the code does is there every time, a pause of the computer is not
  let whole = Infinity, stall = Infinity;
  for (let i = 0; i < ROUNDS; i++) {
    const s = filled(MANY), t0 = performance.now();
    s.topics();
    whole = Math.min(whole, performance.now() - t0);
    const unread = filled(MANY);
    stall = Math.min(stall, await longestStall(() => compareQuestions(unread, model, 'plant')));
  }
  const message = `longest stall ${Math.round(stall)} ms, the sort in one piece ${Math.round(whole)} ms`;
  t.diagnostic(message);
  assert.ok(stall < whole / 2, message);
});

for (const known of [false, true]) for (const readerWaits of [true, false]) test(`S4 ${known ? 'many new topics' : 'the first order'}, ${readerWaits ? 'a reader that waits' : 'a reader that does not wait'}: the order made ahead is the order topics() gives`, { timeout: 300_000 }, async () => {
  const s = createSession({ connector: {} as never, decoders: [jsonDecoder], separator: '.' });
  const names: string[] = [];
  const come = (many: number): void => { for (let i = 0; i < many; i++) { const topic = `t.${mixed(names.length, 999_983)}`; names.push(topic); s.ingest({ topic, payload, receivedAt: START }); } };
  const given = (): string[] => s.topics().map((x) => x.topic);
  const expected = (): string[] => [...names].sort();
  come(30_000);
  if (known) { given(); come(30_000); }
  const made = s.settleTopics?.();
  // the topics do not stop while the order is made
  for (let turn = 0; turn < 3; turn++) { come(400); await new Promise((ok) => setImmediate(ok)); }
  if (!readerWaits) assert.deepEqual(given(), expected(), 'read while the order is made');
  come(400);
  await made;
  assert.deepEqual(given(), expected(), 'after the order was made');
  come(400);
  assert.deepEqual(given(), expected(), 'with topics that came after it');
});
