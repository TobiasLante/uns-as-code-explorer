// MCP oracle 0.2.19 F5 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026 ~06:00 UTC: "setzt alles um" (F5 + skill rework). Live demo on the public broker (18.11.): BUSINESS holds 1.94 M records;
// the scan reads at most NATS_HISTORY_LIMIT (20 000) per stream, its kinds from a 2 000-message sample — ProductionOrder (rare) is never
// sampled, so order_context("CO-2026-11-12-102839-5150") answered "no record of the order on the broker" although the broker holds it
// (direct get: business.factory.werk1.ProductionOrder.erp-production-orders.created.CO-2026-11-12-102839-5150). A record answer must load
// what its question needs before it answers — by key where the subject names the key, by source where records join by value.
//   P0 types: FillPort { record(sourceId, id): Promise<number | undefined>; source(sourceId): Promise<{ subjects: number; read: number } |
//      undefined> } — record = the record by its key (session.loadRecords), source = the newest records of a whole source (connector.readFilter
//      over the source's IT subject filter); createUnsContext(session, ref, { fill }); UnsContext.fill(tool, args): Promise<Unknown[]>
//   P1 fill('orderContext', { order }): record(s, order) for every IT source of profile SMProfile-ProductionOrder; source(x) for every IT source
//      of the profiles the order's answer joins: SegmentResponse, JobOrder, MaterialLot, InspectionLot (werk1: erp-segment-responses,
//      erp-job-orders, erp-material-lots, sim-v5-qms-inspections). Not the order's source as a whole, nothing unrelated (sim-v5-erp-calendar).
//   P2 fill('follow', { sourceId, id }): record(sourceId, id), and source(x) for every IT source with a source edge to or from sourceId's
//      profile (werk1 erp-production-orders: erp-segment-responses RESPONDS_TO it) — never an unrelated source (sim-v5-erp-calendar)
//   P3 fill('joinedRecords', { element }): source(x) for every IT source with an edge to equipment (targetIdProp element_id) — werk1
//      erp-segment-responses, erp-job-orders, sim-v5-qms-inspections — not erp-production-orders, not sim-v5-erp-calendar; no record()
//   P4 asked once: a second fill within 120 s asks no source and no record key again (the same answers' unknowns come back)
//   P5 cut: source() → read < subjects ⇒ an unknown naming the sourceId, "read <read> of <subjects>" and "newest"; read = subjects ⇒ none;
//      source() → undefined ⇒ an unknown naming the sourceId with "could not be read"
//   P6 no fill port (a replay): fill → [] and nothing asked
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f5-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));
const session = () => { const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' }); s.setModel(model, 'werk1'); return s; };

const O = 'CO-2026-11-12-102839-5150';
function spy(answer: (sourceId: string) => { subjects: number; read: number } | undefined = () => ({ subjects: 10, read: 10 })) {
  const records: string[] = [], sources: string[] = [];
  const port: FillPort = {
    record: async (sourceId, id) => { records.push(`${sourceId}/${id}`); return 1; },
    source: async (sourceId) => { sources.push(sourceId); return answer(sourceId); },
  };
  return { port, records, sources };
}

test('P1 order: the order by key, the joined sources whole', async () => {
  const s = spy();
  const u = await createUnsContext(session(), REF, { fill: s.port }).fill!('orderContext', { order: O });
  assert.deepEqual(s.records, [`erp-production-orders/${O}`]);
  for (const x of ['erp-segment-responses', 'erp-job-orders', 'erp-material-lots', 'sim-v5-qms-inspections']) assert.ok(s.sources.includes(x), x);
  for (const x of ['erp-production-orders', 'sim-v5-erp-calendar']) assert.ok(!s.sources.includes(x), `not ${x}`);
  assert.deepEqual(u, []);
});

test('P2 follow: the record by key, its neighbour sources whole', async () => {
  const s = spy();
  await createUnsContext(session(), REF, { fill: s.port }).fill!('follow', { sourceId: 'erp-production-orders', id: O });
  assert.deepEqual(s.records, [`erp-production-orders/${O}`]);
  assert.ok(s.sources.includes('erp-segment-responses'), JSON.stringify(s.sources));
  assert.ok(!s.sources.includes('sim-v5-erp-calendar'));
});

test('P3 joined records: the sources with an edge to equipment', async () => {
  const s = spy();
  await createUnsContext(session(), REF, { fill: s.port }).fill!('joinedRecords', { element: 'sgm-005' });
  for (const x of ['erp-segment-responses', 'erp-job-orders', 'sim-v5-qms-inspections']) assert.ok(s.sources.includes(x), x);
  for (const x of ['erp-production-orders', 'sim-v5-erp-calendar']) assert.ok(!s.sources.includes(x), `not ${x}`);
  assert.deepEqual(s.records, []);
});

test('P4 asked once within 120 s', async () => {
  const s = spy();
  const ctx = createUnsContext(session(), REF, { fill: s.port });
  await ctx.fill!('orderContext', { order: O });
  const [r, q] = [s.records.length, s.sources.length];
  await ctx.fill!('orderContext', { order: O });
  await ctx.fill!('joinedRecords', { element: 'sgm-005' });
  assert.equal(s.records.length, r, 'the order key is not asked again');
  assert.ok(s.sources.slice(q).every((x) => !s.sources.slice(0, q).includes(x)), `no source asked twice: ${JSON.stringify(s.sources)}`);
});

test('P5 a cut or unreadable source is an unknown with its reason', async () => {
  const s = spy((x) => (x === 'erp-material-lots' ? { subjects: 31000, read: 20000 } : x === 'sim-v5-qms-inspections' ? undefined : { subjects: 5, read: 5 }));
  const u = await createUnsContext(session(), REF, { fill: s.port }).fill!('orderContext', { order: O });
  assert.ok(u.some((x) => /erp-material-lots/.test(x.question + x.reason) && /read 20000 of 31000/.test(x.reason) && /newest/i.test(x.reason)), JSON.stringify(u));
  assert.ok(u.some((x) => /sim-v5-qms-inspections/.test(x.question + x.reason) && /could not be read/i.test(x.reason)), JSON.stringify(u));
  assert.ok(!u.some((x) => /erp-job-orders/.test(x.question + x.reason)), 'a source read whole is no unknown');
});

test('P6 no fill port: nothing asked, no unknown', async () => {
  const ctx = createUnsContext(session(), REF);
  assert.deepEqual(await ctx.fill!('orderContext', { order: O }), []);
});
