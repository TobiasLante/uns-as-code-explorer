// UX-G2 oracle (0.2.13): after the scan the session asks the broker for every IT source of the model that has no record in the current
// subject form — by the subject filter of the current form and of the previous form (model git history) — so a small kind the scan's
// sample missed (the articles on the demo) is read, and Gaps can say "asked, nothing there". Real model next @67468a0, a stand-in connector.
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
  dir = mkdtempSync(join(tmpdir(), 'ux-complete-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
function standIn(withRead: boolean): { c: Connector; asked: string[] } {
  let deliver: ((m: Message) => void) | undefined;
  const asked: string[] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll(cb) {
      deliver = cb;
      cb({ topic: 'business.factory.werk1.ProductionOrder.erp-production-orders.created.PO-1', payload: enc({ data: { production_order_no: 'PO-1' } }), receivedAt: 1 });
      cb({ topic: 'business.factory.erp-material-lots.material_lot.created.L-1', payload: enc({ data: { material_lot_no: 'L-1' } }), receivedAt: 1 });
    },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 2 } }),
    async close() { /* stand-in */ },
  };
  if (withRead) c.readFilter = async (filter: string) => {
    asked.push(filter);
    if (filter === 'business.*.werk1.*.sim-v5-erp-articles.*.*') {
      deliver!({ topic: 'business.factory.werk1.Article.sim-v5-erp-articles.created.A-1', payload: enc({ data: { article_no: 'A-1' } }), receivedAt: 2, meta: { history: 'true' } });
      return { subjects: 1, read: 1 };
    }
    return { subjects: 0, read: 0 };
  };
  return { c, asked };
}

test('every IT source without a current record is asked for, in the current and the previous form; what comes is a record', async () => {
  const { c, asked } = standIn(true);
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  const r = (await s.completeSources())!;
  assert.ok(r, 'the connector can read by filter');
  assert.ok(asked.includes('business.*.werk1.*.sim-v5-erp-articles.*.*'), asked.slice(0, 4).join(' | '));
  assert.ok(asked.includes('business.*.sim-v5-erp-articles.*.*.*'), 'the previous form too');
  assert.ok(!asked.some((f) => f.includes('.erp-production-orders.')), 'a source with a current record is not asked');
  assert.ok(asked.includes('business.*.werk1.*.erp-material-lots.*.*'), 'a source heard only in the previous form is asked for its current form');
  assert.deepEqual(r['sim-v5-erp-articles'], { now: 1, before: 0 });
  assert.deepEqual(r['erp-material-lots'], { now: 0, before: 0 });
  assert.equal(r['erp-production-orders'], undefined);
  assert.ok(s.records()!.get('sim-v5-erp-articles', 'A-1'), 'the article read by filter is a record now');
  assert.deepEqual(await s.completeSources(), r, 'asked once per model: the second call gives the same answer without asking again');
  assert.equal(asked.length, new Set(asked).size);
});

test('a connector that cannot read by filter: undefined (Gaps then says "not seen", not "silent")', async () => {
  const { c } = standIn(false);
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(model, 'werk1');
  assert.equal(await s.completeSources(), undefined);
});
