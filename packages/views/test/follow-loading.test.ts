// UX-F2 oracle (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses from the broker). followRecordLoading(session, …) is
// Follow as before (followRecord), and where a link of a step that leads on (depth < maxDepth) is not found and says where its target
// would come from (loadFrom), the session asks the broker for that record by id; then Follow runs again — level by level, so a target
// found that way can lead to the next (a customer order, then its customer). Measured on the demo broker before: Follow found the order
// of 681 of 2,188 final inspection lots, all 2,188 exist there. Real model next @67468a0, a stand-in connector with readLast.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector, ConnectorInfo } from '@uns-explorer/connector-api';
import type { Message } from '@uns-explorer/core';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { followRecord, followRecordLoading } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-follow-load-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
const BROKER: Record<string, [string, unknown]> = {
  'business.*.werk1.*.erp-customer-orders.*.CO-9': ['business.factory.werk1.CustomerOrder.erp-customer-orders.created.CO-9', { data: { order_no: 'CO-9', customer_ref: 'K-1' } }],
  'business.*.werk1.*.sim-v5-erp-customers.*.K-1': ['business.factory.werk1.Customer.sim-v5-erp-customers.created.K-1', { data: { customer_no: 'K-1' } }],
};
async function session(withRead: boolean): Promise<{ s: Session; asked: string[][] }> {
  let deliver: ((m: Message) => void) | undefined;
  const asked: string[][] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll(cb) {
      deliver = cb;
      cb({ topic: 'business.factory.werk1.InspectionLot.sim-v5-qms-inspections.created.I-1', payload: enc({ data: { lot_no: 'I-1', order_ref: 'CO-9', article_ref: 'A-1', lot_type: 'final' } }), receivedAt: 1 });
      cb({ topic: 'business.factory.werk1.Article.sim-v5-erp-articles.created.A-1', payload: enc({ data: { article_no: 'A-1' } }), receivedAt: 1 });
    },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 2 } }),
    async close() { /* stand-in */ },
  };
  if (withRead) c.readLast = async (filters: string[]) => {
    asked.push(filters);
    let n = 0;
    for (const f of filters) { const hit = BROKER[f]; if (hit) { deliver!({ topic: hit[0], payload: enc(hit[1]), receivedAt: 2, meta: { history: 'true' } }); n++; } }
    return n;
  };
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  await s.start({ url: 'nats://x' });
  return { s, asked };
}
const keys = (steps: { key: string; depth: number }[] | undefined) => (steps ?? []).map((x) => `${x.depth} ${x.key}`);

test('an inspection lot whose order is not loaded: Follow loads the order, then its customer — level by level', async () => {
  const { s, asked } = await session(true);
  assert.ok(!keys(followRecord(s, 'sim-v5-qms-inspections', 'I-1', 2)).some((k) => k.includes('erp-customer-orders/')), 'without loading: no order');
  const steps = await followRecordLoading(s, 'sim-v5-qms-inspections', 'I-1', 2);
  const k = keys(steps);
  assert.ok(k.includes('1 erp-customer-orders/CO-9'), k.join(' | '));
  assert.ok(k.includes('2 sim-v5-erp-customers/K-1'), k.join(' | '));
  const lot = steps!.find((x) => x.key === 'sim-v5-qms-inspections/I-1')!;
  assert.equal(lot.links.find((l) => l.field === 'order_ref')!.found, true, 'the lot\'s order link is found now');
  assert.equal(asked.length, 2, 'two rounds: the order, then the customer');
  assert.ok(asked[0]!.includes('business.*.werk1.*.erp-customer-orders.*.CO-9'));
  assert.ok(asked[1]!.includes('business.*.werk1.*.sim-v5-erp-customers.*.K-1'));
});

test('the last level is not loaded on (it leads nowhere); nothing missing asks nothing; no reader: Follow as before', async () => {
  const one = await session(true);
  const k1 = keys(await followRecordLoading(one.s, 'sim-v5-qms-inspections', 'I-1', 1));
  assert.ok(k1.includes('1 erp-customer-orders/CO-9'), k1.join(' | '));
  assert.ok(!one.asked.flat().some((f) => f.includes('sim-v5-erp-customers')), 'the customer of a depth-1 order is not asked at maxDepth 1');
  const again = one.asked.length;
  await followRecordLoading(one.s, 'sim-v5-erp-articles', 'A-1', 2);
  assert.equal(one.asked.length, again, 'the article has nothing missing that leads on');
  const none = await session(false);
  assert.deepEqual(keys(await followRecordLoading(none.s, 'sim-v5-qms-inspections', 'I-1', 2)), keys(followRecord(none.s, 'sim-v5-qms-inspections', 'I-1', 2)));
});
