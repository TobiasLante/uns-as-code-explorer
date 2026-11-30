// SEC-9 oracle (audit 0.2.14 #9): loadRecords (UX-F2, 0.2.14) asked for every record it was given in one question — a record with
// 2,000 *_ref fields made 4,000 filters in one readLast call — remembered every record it ever asked, and an id with a lone surrogate
// ("\ud800") made encodeURIComponent throw, so Follow failed. Now: at most 100 records and at most 400 filters per call (the rest on the
// next call, not marked as asked), at most 5,000 records remembered (the oldest go first), an id that cannot be encoded is skipped.
// Real model next @67468a0, a stand-in connector.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector, ConnectorInfo } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '../src/index.ts';
import type { Session } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-sec9-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

async function session(): Promise<{ s: Session; asked: string[][] }> {
  const asked: string[][] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll() { /* nothing heard */ },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 0 } }),
    async readLast(filters: string[]) { asked.push(filters); return 0; },
    async close() { /* stand-in */ },
  };
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  return { s, asked };
}
const orders = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ sourceId: 'erp-customer-orders', id: `CO-${from + i}` }));
const idsOf = (filters: string[]) => new Set(filters.map((f) => f.split('.').at(-1)!));

test('2,000 records in one call: one question of at most 400 filters for at most 100 records; the next call asks the next ones', async () => {
  const { s, asked } = await session();
  const wanted = orders(0, 2000);
  assert.equal(await s.loadRecords(wanted), 0);
  assert.equal(asked.length, 1, 'one question per call');
  assert.ok(asked[0]!.length <= 400, `at most 400 filters, got ${asked[0]!.length}`);
  const first = idsOf(asked[0]!);
  assert.ok(first.size > 0 && first.size <= 100, `at most 100 records, got ${first.size}`);
  assert.ok(first.has('CO-0'), 'in the order given');
  await s.loadRecords(wanted);
  assert.equal(asked.length, 2);
  const second = idsOf(asked[1]!);
  assert.ok(asked[1]!.length <= 400 && second.size > 0 && second.size <= 100);
  assert.deepEqual([...second].filter((x) => first.has(x)), [], 'the records of the first call are not asked again; the ones left out are');
});

test('at most 5,000 records remembered: the oldest is asked again, the newest is not', async () => {
  const { s, asked } = await session();
  for (let b = 0; b < 51; b++) await s.loadRecords(orders(b * 100, 100));
  const n = asked.length;
  await s.loadRecords(orders(5099, 1));
  assert.equal(asked.length, n, 'the newest is remembered');
  await s.loadRecords(orders(0, 1));
  assert.equal(asked.length, n + 1, 'the oldest was dropped: asked again');
});

test('an id with a lone surrogate (encodeURIComponent throws): skipped, the call returns, the other records are asked', async () => {
  const { s, asked } = await session();
  assert.equal(await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-\ud800' }, { sourceId: 'erp-customer-orders', id: 'CO-9' }]), 0);
  assert.equal(asked.length, 1);
  assert.deepEqual([...idsOf(asked[0]!)], ['CO-9']);
  assert.equal(await s.loadRecords([{ sourceId: 'erp-customer-orders', id: '\udfff' }]), 0, 'nothing else to ask: 0');
});
