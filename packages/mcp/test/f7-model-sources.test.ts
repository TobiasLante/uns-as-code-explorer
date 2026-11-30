// MCP oracle 0.2.19 F7 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "ssot sind die git schemas und der sim/mcp" · "plan f7 freigegeben. kein hardcoding. wir fixen alles". The skill held werk1
// facts (source ids in its routes, "no TestSpecification source in sites/<site>", a relation table with werk1 files and columns): a copy of git
// that is wrong for the next plant or the next commit. The skill keeps only the procedure; what a plant has comes from the tools:
//   M1 modelSources(profile): profile = a profileId (SMProfile-MaterialLot) or its kgNodeLabel (MaterialLot) → result { profileId, label,
//      sources: [{ sourceId, file, sourceType, fields }] } — the site's sources whose profileRef is that profile, sorted by sourceId; fields =
//      the sorted smAttribute names of its mappings; a claim per source (relation "source profileRef → profile", file, basis model)
//   M2 a profile of the standard that no source of the site delivers → sources [] and an unknown naming the profile and "no source" and
//      sites/<site>/sources (werk1: TestSpecification); the profile file is a claim (the class exists in the standard)
//   M3 a name that is no profile → result undefined, unknown "no profile"
//   F7a follow with no sourceId ('' ): the record is found by its key among the site's records — one hit → the same answer as with its
//      sourceId; several (the same key in two sources) → result undefined, an unknown naming every candidate sourceId; none → unknown
//      "no record with that key"
//   F7b fill('follow', { sourceId: '', id }) asks record(x, id) for every IT source of the site (no source guessed, none skipped)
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
import type { Session } from '@uns-explorer/session';
import { createUnsContext } from '../src/index.ts';
import type { ModelRef, FillPort } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-f7-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  model = await loadModel(openRepo(dir), (await openRepo(dir).branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

type R = { entity: string; profile: string; sourceId: string; id: string; data: Record<string, unknown> };
function hub(recs: R[]): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  let at = Date.parse('2026-11-18T05:00:00Z');
  for (const r of recs) {
    const payload = { data: r.data, delivery: 'transactional', entity: r.entity, eventType: 'created', id: r.id, profileRef: r.profile, timestamp: new Date(at).toISOString() };
    s.ingest({ topic: `business.factory.werk1.${r.entity}.${r.sourceId}.created.${encodeURIComponent(r.id).replace(/\./g, '%2E')}`, payload: Buffer.from(JSON.stringify(payload)), receivedAt: at, meta: { stream: 'BUSINESS' } });
    at += 1000;
  }
  return s;
}
const O = 'CO-2026-11-12-102839-5150';
const PO: R = { entity: 'ProductionOrder', profile: 'SMProfile-ProductionOrder', sourceId: 'erp-production-orders', id: O, data: { production_order_no: O } };
const SR: R = { entity: 'SegmentResponse', profile: 'SMProfile-SegmentResponse', sourceId: 'erp-segment-responses', id: 'RK-1', data: { segment_response_no: 'RK-1', production_order_ref: O, equipment_ref: 'sgm-05' } };
type MS = { profileId: string; label: string; sources: { sourceId: string; file: string; sourceType: string; fields: string[] }[] };

test('M1 the sources of a profile, by profileId or by label, from git', () => {
  for (const p of ['SMProfile-MaterialLot', 'MaterialLot']) {
    const a = createUnsContext(hub([]), REF).modelSources!(p);
    assert.deepEqual(a.result as unknown as MS, { profileId: 'SMProfile-MaterialLot', label: 'MaterialLot', sources: [{ sourceId: 'erp-material-lots', file: 'sites/werk1/sources/rest/erp-material-lots.json', sourceType: 'rest',
      fields: ['article_ref', 'created_at', 'job_order_ref', 'location_ref', 'material_lot_no', 'quantity', 'status', 'unit_of_measure', 'updated_at', 'workorder_ref'] }] }, p);
    assert.ok(a.claims.some((c) => c.file === 'sites/werk1/sources/rest/erp-material-lots.json' && c.relation === 'source profileRef → profile' && c.basis === 'model'));
  }
});

test('M2 a profile no source delivers: [] and an unknown naming the sources folder', () => {
  const a = createUnsContext(hub([]), REF).modelSources!('TestSpecification');
  assert.deepEqual((a.result as unknown as MS).sources, []);
  assert.equal((a.result as unknown as MS).profileId, 'SMProfile-TestSpecification');
  assert.ok(a.unknown.some((u) => /TestSpecification/.test(u.question + u.reason) && /no source/i.test(u.reason) && /sites\/werk1\/sources/.test(u.reason)), JSON.stringify(a.unknown));
  assert.ok(a.claims.some((c) => c.file === 'standard/profiles/quality/test-specification.json'), 'the class exists in the standard');
});

test('M3 no profile of that name', () => {
  const a = createUnsContext(hub([]), REF).modelSources!('RUNS_ON');
  assert.equal(a.result, undefined);
  assert.ok(a.unknown.some((u) => /no profile/i.test(u.reason)));
});

test('F7a follow by key alone: one hit = the same answer; two = unknown with the candidates; none = unknown', () => {
  const s = hub([PO, SR]);
  const ctx = createUnsContext(s, REF);
  assert.deepEqual(ctx.follow('', O, 1).result, ctx.follow('erp-production-orders', O, 1).result);
  const two = createUnsContext(hub([PO, { ...SR, id: O, data: { ...SR.data, segment_response_no: O } }]), REF).follow('', O, 1);
  assert.equal(two.result, undefined);
  assert.ok(two.unknown.some((u) => /erp-production-orders/.test(u.reason) && /erp-segment-responses/.test(u.reason)), JSON.stringify(two.unknown));
  const none = ctx.follow('', 'CO-NOPE', 1);
  assert.equal(none.result, undefined);
  assert.ok(none.unknown.some((u) => /no record with that key/i.test(u.reason)));
});

test('F7b fill for a follow by key alone asks every IT source of the site', async () => {
  const asked: string[] = [];
  const port: FillPort = { record: async (sid, id) => { asked.push(`${sid}/${id}`); return 0; }, source: async () => ({ subjects: 0, read: 0 }) };
  await createUnsContext(hub([]), REF, { fill: port }).fill!('follow', { sourceId: '', id: O });
  const it = model.sites.find((x) => x.name === 'werk1')!.sources.filter((x) => x.json['sourceType'] === 'rest').map((x) => x.sourceId);
  for (const sid of ['erp-production-orders', 'erp-segment-responses', 'erp-material-lots', 'sim-v5-qms-inspections']) assert.ok(asked.includes(`${sid}/${O}`), sid);
  assert.ok(asked.length >= it.length - 1, `every IT source: ${asked.length} of ${it.length}`);
  assert.ok(!asked.some((a) => a.startsWith('opcua-')), 'no OT source');
});
