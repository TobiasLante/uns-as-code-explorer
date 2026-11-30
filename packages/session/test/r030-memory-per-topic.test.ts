// 0.3.0 memory oracle (QA compare 0.2.24: the app held 2,096 MB at its peak, limit 1,500; live on the demo hub ~285 k topics and ~250 k
// records held ~1.1 GB of heap and ~250 MB of payload bytes before Compare started). Per topic the session kept the last message's bytes
// next to the same JSON decoded, the topic tree kept its own copies of the messages, two arrays with room for 17 per topic, a map entry
// for the newest time and one for the last value, and every string of every decoded record once more. 100,000 record topics shaped
// like the demo's business records (real model next @67468a0): heap + array buffers per topic, after a full GC, stay under the bound
// (before: ~4,400 bytes per topic; after: ~2,000).
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mem-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
const used = () => { for (let i = 0; i < 3; i++) gc(); const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers; };
const iso = (ms: number) => new Date(ms).toISOString();
// a production order as the demo's ERP sends it: an envelope, ~25 fields, ids and times of its own, statuses and refs that recur
const order = (i: number) => {
  const t = 1_795_000_000_000 + i * 7_000, no = `CO-2026-11-${String(10 + (i % 18))}-${String(100000 + i)}-${i % 9973}`;
  return { data: { production_order_no: no, article_name: `14-${String(i % 400).padStart(4, '0')}-0${i % 90}`, article_ref: `_V4_14-${String(i % 400).padStart(4, '0')}-0${i % 90}`,
    confirmed: i % 3 !== 0, created_at: iso(t), currency: 'EUR', customer_name: ['Helvetia Präzisionsteile AG', 'Nordwerk GmbH', 'Alpen Hydraulik KG'][i % 3]!, customer_ref: `CUST-${i % 60}`,
    due_date: iso(t + 86_400_000 * (i % 30)), machine_ref: `sgm-${String(i % 24).padStart(2, '0')}`, operations_type: 'Production', planned_machine_ref: 'POOL-SGM', priority: ['LOW', 'NORMAL', 'HIGH'][i % 3]!,
    quantity: 10 + (i % 500), quantity_scrap: i % 7, shift: ['FS', 'SS', 'NS'][i % 3]!, status: ['Released', 'Running', 'Completed'][i % 3]!, status_code: i % 5, total_amount: (i % 1000) / 10, updated_at: iso(t + 3_600_000) },
    delivery: 'transactional', element_id: 'factory.werk1', entity: 'ProductionOrder', eventType: 'created', id: no, msgId: `erp-production-orders:${no}:created:${(i * 2654435761 >>> 0).toString(16)}`,
    profileRef: 'SMProfile-ProductionOrder', timestamp: iso(t + 60_000) };
};

test('100,000 record topics: the session holds at most 2,500 bytes per topic (heap + payload bytes), record index included', () => {
  const N = 100_000;
  const enc = new TextEncoder();
  const msg = (i: number) => { const o = order(i); return { topic: `business.factory.werk1.ProductionOrder.erp-production-orders.created.${o.id}`, payload: enc.encode(JSON.stringify(o)), receivedAt: 1_795_000_000_000 + i, meta: { stream: 'BUSINESS', history: 'true' } }; };
  const bytes = msg(0).payload.byteLength;
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  const before0 = used();
  // the connector hands each message over once, as it came: what stays is what the session keeps
  for (let i = 0; i < N; i++) s.ingest(msg(i));
  const per = (used() - before0) / N;
  assert.equal(s.topicCount(), N);
  assert.equal(s.records()?.all().length, N, 'every topic is a record of the model');
  const one = s.topic(`business.factory.werk1.ProductionOrder.erp-production-orders.created.${order(77).id}`)!;
  assert.equal(new TextDecoder().decode(one.payload), JSON.stringify(order(77)), 'the last message, byte for byte');
  assert.ok(per <= 2500, `${Math.round(per)} bytes per topic (a payload ~${bytes} bytes as it came)`);
});
