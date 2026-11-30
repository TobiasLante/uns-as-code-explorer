// UX-F2 oracle (0.2.14, owner 11.11.2026 "ja": Follow loads a target it misses). session.loadRecords([{ sourceId, id }]) asks the broker
// for those records by id: one subject filter per record in the current subject form and in the previous one (model git history), the
// other tokens left open (enterprise, entity, event type — a record has a subject per event type, the newest wins). What comes in is a
// record like any other. Each record is asked once per model (a miss too, for a while — a click on Follow must not ask again and again).
// An id that cannot stand in a subject token as it is (a dot, a blank, a wildcard) is asked percent-encoded, as the Explorer decodes it.
// Real model next @67468a0, a stand-in connector.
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
import { createSession } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-load-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
function standIn(withRead: boolean): { c: Connector; asked: string[][] } {
  let deliver: ((m: Message) => void) | undefined;
  const asked: string[][] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll(cb) { deliver = cb; },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 0 } }),
    async close() { /* stand-in */ },
  };
  if (withRead) c.readLast = async (filters: string[]) => {
    asked.push(filters);
    let n = 0;
    if (filters.includes('business.*.werk1.*.erp-customer-orders.*.CO-9')) {
      deliver!({ topic: 'business.factory.werk1.CustomerOrder.erp-customer-orders.created.CO-9', payload: enc({ data: { order_no: 'CO-9', customer_name: 'old' } }), receivedAt: 5, meta: { history: 'true' } });
      deliver!({ topic: 'business.factory.werk1.CustomerOrder.erp-customer-orders.updated.CO-9', payload: enc({ data: { order_no: 'CO-9', customer_name: 'new' } }), receivedAt: 7, meta: { history: 'true' } });
      n += 2;
    }
    return n;
  };
  return { c, asked };
}

test('a record asked by id: its subject in the current and the previous form; what comes is a record, the newest event wins', async () => {
  const { c, asked } = standIn(true);
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  assert.equal(s.records()!.get('erp-customer-orders', 'CO-9'), undefined);
  const n = await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-9' }, { sourceId: 'erp-customer-orders', id: 'CO-404' }]);
  assert.equal(n, 2);
  assert.equal(asked.length, 1, 'one question to the connector for all records of a call');
  assert.deepEqual([...asked[0]!].sort(), [
    'business.*.erp-customer-orders.*.*.CO-404', 'business.*.erp-customer-orders.*.*.CO-9',
    'business.*.werk1.*.erp-customer-orders.*.CO-404', 'business.*.werk1.*.erp-customer-orders.*.CO-9',
  ]);
  const r = s.records()!.get('erp-customer-orders', 'CO-9');
  assert.equal(r?.data['customer_name'], 'new');
});

test('asked once: the same id again (found or not) asks nothing; another model asks again', async () => {
  const { c, asked } = standIn(true);
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-9' }, { sourceId: 'erp-customer-orders', id: 'CO-404' }]);
  assert.equal(await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-9' }, { sourceId: 'erp-customer-orders', id: 'CO-404' }]), 0);
  assert.equal(asked.length, 1, 'nothing asked the second time');
  s.setModel(structuredClone(model) as Model, 'werk1');
  await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-404' }]);
  assert.equal(asked.length, 2, 'a new model: asked again');
});

test('an id that is no subject token as it is: asked percent-encoded; an unknown source, nothing to ask, no reader: 0', async () => {
  const { c, asked } = standIn(true);
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO 1.2*' }]);
  assert.deepEqual([...asked[0]!].sort(), ['business.*.erp-customer-orders.*.*.CO%201%2E2%2A', 'business.*.werk1.*.erp-customer-orders.*.CO%201%2E2%2A']);
  assert.equal(await s.loadRecords([{ sourceId: 'no-such-source', id: 'X-1' }, { sourceId: 'erp-customer-orders', id: '' }]), 0);
  assert.equal(asked.length, 1, 'nothing asked for an unknown source or an empty id');
  const { c: c2 } = standIn(false);
  const s2 = createSession({ connector: c2, decoders: [jsonDecoder], separator: '.' });
  await s2.start({ url: 'nats://x' });
  s2.setModel(model, 'werk1');
  assert.equal(await s2.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-9' }]), 0, 'Kafka, MQTT: no reader, Follow stays as it is');
});
