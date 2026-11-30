// SEC-9 oracle (audit 0.2.14 #9): Follow with loading (UX-F2, 0.2.14) asked the broker for every missing target of a round at once —
// a record with 2,000 *_ref fields gave 4,000 filters in one readLast call, per click — and one reference with a lone surrogate
// ("\ud800") made the id encoding throw, so Follow failed. Now: at most 100 records asked per round, at most 400 filters per readLast
// call, at most maxDepth rounds; an id that cannot be encoded is skipped and Follow returns its steps.
// Real model next @67468a0, a stand-in connector with readLast that has every order asked for.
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
import { followRecordLoading } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-follow-bounds-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
// the lot I-1 with these data; readLast answers every order it is asked for (current form, by its id)
async function session(data: Record<string, unknown>): Promise<{ s: Session; asked: string[][] }> {
  let deliver: ((m: Message) => void) | undefined;
  const asked: string[][] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll(cb) {
      deliver = cb;
      cb({ topic: 'business.factory.werk1.InspectionLot.sim-v5-qms-inspections.created.I-1', payload: enc({ data: { lot_no: 'I-1', lot_type: 'final', ...data } }), receivedAt: 1 });
    },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 1 } }),
    async readLast(filters: string[]) {
      asked.push(filters);
      let n = 0;
      for (const f of filters) {
        const t = f.split('.');
        if (t.length !== 7 || t[2] !== 'werk1' || t[4] !== 'erp-customer-orders') continue;
        deliver!({ topic: `business.factory.werk1.CustomerOrder.erp-customer-orders.created.${t[6]}`, payload: enc({ data: { order_no: t[6] } }), receivedAt: 2, meta: { history: 'true' } });
        n++;
      }
      return n;
    },
    async close() { /* stand-in */ },
  };
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  await s.start({ url: 'nats://x' });
  return { s, asked };
}

test('a record with 2,000 *_ref fields: per round at most 100 records in at most 400 filters, at most maxDepth rounds', async () => {
  const refs = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`f${i}_order_ref`, `CO-${i}`]));
  const { s, asked } = await session(refs);
  const sources = new Set(model.sites.find((x) => x.name === 'werk1')!.sources.map((x) => x.sourceId));
  const steps = await followRecordLoading(s, 'sim-v5-qms-inspections', 'I-1', 2);
  assert.ok(steps !== undefined && steps.length > 1, 'Follow returns its steps, with orders loaded');
  assert.ok(asked.length >= 1 && asked.length <= 2, `at most maxDepth (2) rounds, got ${asked.length}`);
  for (const [round, filters] of asked.entries()) {
    assert.ok(filters.length <= 400, `round ${round}: at most 400 filters, got ${filters.length}`);
    const records = new Set(filters.map((f) => `${f.split('.').find((t) => sources.has(t))}/${f.split('.').at(-1)}`));
    assert.ok(records.size <= 100, `round ${round}: at most 100 records, got ${records.size}`);
  }
  assert.ok(new Set(asked.flat()).size === asked.flat().length, 'no filter asked twice');
});

test('a reference with a lone surrogate: Follow returns its steps; the other missing targets are still asked', async () => {
  const { s, asked } = await session({ order_ref: 'CO-\ud800', f1_order_ref: 'CO-7' });
  const steps = await followRecordLoading(s, 'sim-v5-qms-inspections', 'I-1', 2);
  assert.ok(steps !== undefined && steps.some((x) => x.key === 'sim-v5-qms-inspections/I-1'));
  assert.ok(asked.flat().some((f) => f.endsWith('.CO-7')), 'CO-7 is asked');
  assert.ok(steps.some((x) => x.key === 'erp-customer-orders/CO-7'), 'and found');
});
