// SEC-1 oracle (audit 0.2.14 #1, critical): the session builds subject filters from model strings — the convention's subject patterns,
// a source's sourceId, the site — and hands them to the connector (completeSources → readFilter, loadRecords → readLast). A model git
// is not trusted: a string with CR/LF there became protocol lines of their own on the customer's broker (NATS puts a consumer's filter
// into the request subject). A pattern whose literal tokens, or a sourceId or site with whitespace or a control character, is dropped
// before it reaches the connector; everything else is asked as before. Real model next @67468a0, made hostile, a stand-in connector.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector, ConnectorInfo } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { JsonObject, Model } from '@uns-explorer/model-git';
import { createSession } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-sec1-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

// every filter the connector is asked for, by readFilter and readLast
function standIn(): { c: Connector; filters: string[] } {
  const filters: string[] = [];
  const c: Connector = {
    kind: 'nats',
    async connect() { /* stand-in */ },
    async subscribeAll() { /* nothing heard */ },
    info: (): ConnectorInfo => ({ kind: 'nats', url: 'nats://x', streams: [], scan: { state: 'done', streams: 1, done: 1, read: 0 } }),
    async readFilter(f: string) { filters.push(f); return { subjects: 0, read: 0 }; },
    async readLast(fs: string[]) { filters.push(...fs); return 0; },
    async close() { /* stand-in */ },
  };
  return { c, filters };
}
const unsafe = (f: string) => /[\s\u0000-\u001f\u007f]/.test(f);
const PUB = (what: string) => `\r\nPUB evil.${what} 2\r\nhi\r\nPUB x`;
const it = (m: Model) => ((m.convention!.json['worlds'] as JsonObject)['it'] as JsonObject)['sink'] as JsonObject;

test('CR/LF in a convention pattern and in a sourceId: never handed to the connector; the rest is asked as before', async () => {
  const evil = structuredClone(model) as Model;
  // the current form's pattern with a hostile literal token; the previous form stays as it is
  (it(evil)['subjectPatterns'] as JsonObject)['transactional'] = `business${PUB('pattern')}.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id}`;
  const site = evil.sites.find((s) => s.name === 'werk1')!;
  const co = site.sources.find((s) => s.sourceId === 'erp-customer-orders')!;
  const bad = `erp-x${PUB('source')}`;
  site.sources.push({ ...structuredClone(co), sourceId: bad, path: 'sites/werk1/sources/erp/evil.json' });
  const { c, filters } = standIn();
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(evil, 'werk1');
  await s.completeSources();
  await s.loadRecords([{ sourceId: bad, id: 'X-1' }, { sourceId: 'erp-customer-orders', id: 'CO-9' }, { sourceId: 'erp-customer-orders', id: `CO${PUB('id')}` }]);
  assert.deepEqual(filters.filter(unsafe), [], 'no filter with whitespace or a control character reached the connector');
  assert.ok(filters.includes('business.*.erp-customer-orders.*.*.*'), 'completeSources: the previous form of a sound source is still asked');
  assert.ok(filters.includes('business.*.erp-customer-orders.*.*.CO-9'), 'loadRecords: the previous form of a sound record is still asked');
  assert.ok(filters.some((f) => f.startsWith('business.*.erp-customer-orders.*.*.CO%0D%0APUB')), 'an id with CR/LF is asked percent-encoded, as before');
});

test('CR/LF in the site: the patterns with {site} are dropped, the previous form without it is asked', async () => {
  const evil = structuredClone(model) as Model;
  const name = `werk1${PUB('site')}`;
  evil.sites.find((s) => s.name === 'werk1')!.name = name;
  const { c, filters } = standIn();
  const s = createSession({ connector: c, decoders: [jsonDecoder], separator: '.' });
  await s.start({ url: 'nats://x' });
  s.setModel(evil, name);
  await s.completeSources();
  await s.loadRecords([{ sourceId: 'erp-customer-orders', id: 'CO-9' }]);
  assert.deepEqual(filters.filter(unsafe), [], 'no filter with the site in it reached the connector');
  assert.ok(filters.includes('business.*.erp-customer-orders.*.*.*'));
  assert.ok(filters.includes('business.*.erp-customer-orders.*.*.CO-9'));
});
