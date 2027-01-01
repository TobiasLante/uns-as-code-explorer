// Run both makes the files of the question's work record while it prepares (a CSV per system, the record as JSON), and at the same time the
// rows of UNSaC's window sums. An order's record holds thousands of entries, each read several times, and all of it was done in one piece:
// on a busy computer the window froze for over half a second.
//   W1 the work record's entries are never gone through in one piece
//   W2 the window sums' groups are never gone through in one piece
//   W3 the files made in steps are the files made in one piece
// The work is counted, not timed: how often an entry is read between two turns of the event loop is the same on a fast, slow or busy computer.
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import { csv } from '../src/main/compare.ts';
import { createHandlers } from '../src/main/handlers.ts';
import { recordFiles } from '../src/main/record-files.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-qa671-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const BRANCH = 'fixture-core640-9bc9622';
type Handlers = Record<string, (...a: unknown[]) => Promise<any>>;

/** counts the reads between two turns of the event loop */
class Work {
  most = 0;
  private now = 0;
  total = 0;
  read(): void { this.total++; this.most = Math.max(this.most, ++this.now); }
  turn(): void { this.now = 0; }
}
/** the object with its fields given anew on each read, and each read counted */
function counted<T extends object>(work: Work, fields: T): T {
  const o = {} as T;
  for (const [k, v] of Object.entries(fields)) Object.defineProperty(o, k, { enumerable: true, get: () => { work.read(); return v; } });
  return o;
}

const ENTRIES = 8_000;
const GROUPS = 12_000;
/** a pass over the entries takes a slice of some milliseconds; the test's clock moves on by one for this many reads */
const READS_PER_MS = 50;

function workRecord(work: Work, req: Record<string, unknown>): Record<string, unknown> {
  const anchor = req['anchor'] as { type: string; id: string };
  const entries = Array.from({ length: ENTRIES }, (_, i) => ({
    informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: `C-${i}` },
    path: [counted(work, { from: anchor.type, to: 'BdeConfirmation', relationship: 'FOR_ORDER', direction: 'in', proven: true })],
    data: counted(work, { confirmation_no: `C-${i}`, production_order_no: anchor.id, good_qty: i % 40 }),
  }));
  return { workRecordSpecificationID: req['spec'], anchor, entries, counts: { OperationsPerformance: ENTRIES }, complete: true };
}

function broker(records: Work, windows: Work): unknown {
  const enc = new TextEncoder();
  const recorded = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { subject: string; time: string; data: string });
  return {
    kind: 'nats',
    async connect() {},
    async subscribeAll(on: (m: unknown) => void) { for (const x of recorded) on({ topic: x.subject, payload: enc.encode(x.data), receivedAt: Date.parse(x.time) }); },
    info: () => ({ kind: 'nats', url: 'nats://broker.test:4222', streams: [], link: { state: 'open' }, scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async queryRecord(req: Record<string, unknown>) { return workRecord(records, req); },
    async queryWindow(req: Record<string, unknown>) {
      const sums = Object.fromEntries((req['sum'] as string[]).map((a) => [a, { value: 1 }]));
      return { groups: Array.from({ length: GROUPS }, (_, i) => ({ key: { production_order_no: `O-${i}` }, sums: counted(windows, sums) })), next: null, complete: true, scanned: GROUPS };
    },
    async close() {},
  };
}

async function app(records: Work, windows: Work): Promise<Handlers> {
  const at = mkdtempSync(join(dir, 'app-'));
  const model = join(at, 'model');
  execFileSync('git', ['init', '-q', model]);
  execFileSync('git', ['-C', model, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core640-9bc9622.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', model, 'checkout', '-q', BRANCH]);
  const claudeDir = join(at, 'claude-dir');
  mkdirSync(join(claudeDir, 'unsac-context', 'references'), { recursive: true });
  writeFileSync(join(claudeDir, 'unsac-context', 'SKILL.md'), '# skill\n');
  mkdirSync(join(claudeDir, 'claude-for-manufacturing'), { recursive: true });
  const claude = join(at, 'claude');
  writeFileSync(claude, `#!${process.execPath}\nprocess.stdin.resume(); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, duration_ms: 1, result: 'ok' }) + '\\n'); });\n`);
  chmodSync(claude, 0o755);
  const h = createHandlers({ claude: { find: () => claude, spawn, workDir: join(at, 'work') }, claudeDir, connectorFor: () => broker(records, windows) } as never) as unknown as Handlers;
  assert.equal((await h['useModel']!(model, BRANCH, 'werk1')).ok, true);
  assert.equal((await h['connect']!({ kind: 'nats', url: 'nats://broker.test:4222' })).ok, true);
  return h;
}

/** the work of preparing the 8D question's comparison */
async function prepared(): Promise<{ records: Work; windows: Work }> {
  const records = new Work(), windows = new Work();
  const h = await app(records, windows);
  const question = (await h['compareQuestions']!() as { id: string; en: string }[]).find((x) => x.id === '8d');
  assert.ok(question !== undefined, 'the recording holds an order for the 8D question');
  // time moves on with the work done as well: a slice measured in time ends after the same reads on the fastest computer too
  const realNow = performance.now;
  performance.now = () => realNow.call(performance) + (records.total + windows.total) / READS_PER_MS;
  let turns: NodeJS.Immediate;
  const turn = (): void => { records.turn(); windows.turn(); turns = setImmediate(turn); };
  turn();
  try {
    const started = await h['compareStart']!(question.en);
    assert.equal(started.ok, true, JSON.stringify(started));
  } finally { clearImmediate(turns!); performance.now = realNow; }
  await h['compareStop']!();
  await h['disconnect']!();
  return { records, windows };
}
let run: ReturnType<typeof prepared> | undefined;
const once = (): ReturnType<typeof prepared> => (run ??= prepared());

test(`W1 a work record of ${ENTRIES} entries is never gone through in one piece`, { timeout: 300_000 }, async (t) => {
  const { records } = await once();
  const message = `${records.most} reads of the record's entries in one piece, ${records.total} in all`;
  t.diagnostic(message);
  assert.ok(records.total >= 3 * ENTRIES, `the record's files were made: ${message}`);
  assert.ok(records.most < ENTRIES, message);
});

test(`W2 the window sums of ${GROUPS} groups are never gone through in one piece`, { timeout: 300_000 }, async (t) => {
  const { windows } = await once();
  const message = `${windows.most} reads of the groups' sums in one piece, ${windows.total} in all`;
  t.diagnostic(message);
  assert.ok(windows.total >= GROUPS, `the rows were made: ${message}`);
  assert.ok(windows.most < windows.total / 2, message);
});

test('W3 the work record\'s files hold the same text as when they are made in one piece', () => {
  const entries = [
    { informationObjectType: 'ProductionOrder', object: { id: 'O-1', sourceId: 'orders' }, anchor: true, data: { no: 'O-1', text: 'two\nlines, "quoted"' } },
    { informationObjectType: 'JobOrder', object: { id: 'J-1', sourceId: 'jobs' }, path: [{ from: 'ProductionOrder', to: 'JobOrder', relationship: null, note: 'two\nlines' }], none: undefined, empty: [], data: { no: 'J-1' } },
    { informationObjectType: 'JobOrder', object: { id: 'J-2', sourceId: 'jobs' }, path: [], data: { no: 'J-2', qty: 0, more: { a: [1] } } },
    { informationObjectType: 'JobOrder', object: { id: 'J-3', sourceId: 'jobs' } },
  ];
  const slim = entries.map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'data')));
  for (const rec of [
    { workRecordSpecificationID: 's', anchor: { type: 'ProductionOrder', id: 'O-1' }, entries, counts: { JobOrder: 3 }, none: undefined, notes: ['a\nb'], views: {} },
    { workRecordSpecificationID: 's', entries: [], complete: true },
    { workRecordSpecificationID: 's' },
  ]) {
    const files = recordFiles(rec);
    const expected = { ...rec, entries: rec.entries === entries ? slim : [] };
    assert.equal(files.plant[0]!.text, JSON.stringify(expected, null, 1) + '\n');
    assert.deepEqual(files.both.map((f) => [f.name, f.rows, f.text]), rec.entries !== entries ? [] : [
      ['orders.csv', 1, csv(['no', 'text'], [['O-1', 'two\nlines, "quoted"']])],
      ['jobs.csv', 2, csv(['no', 'qty', 'more'], [['J-1', '', ''], ['J-2', 0, { a: [1] }]])],
    ]);
  }
});
