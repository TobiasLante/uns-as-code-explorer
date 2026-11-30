// 0.7.2-j J5 business side oracle for the Explorer (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 17.11.2026: "die verbindung beider SEITE IST DIE ELEMENT_ID. auch im explorer. den ziehen wir nach. kein hardcoden" · "und sag der
// explorer session, dass es arbeit gibt. die muss das dort fixen. du bist aber verantwortlich, dass es am ende passt".
// From 0.7.2-j every business record envelope carries element_id (top level, next to eventType / id / entity / data): the most specific
// element the record names (unsac-it elementOf: its equipment edge's value through the name table from git), else its site element.
//   B1 the record index keeps it: BusinessRecord.elementId = the envelope's element_id (absent → undefined)
//   B2 machineJoins joins a record carrying element_id over EXACTLY that value: element id → instance (codes along partOf, from the model);
//      how 'element'; the source's own name in data does not decide (element_id wins, even over a name of another machine or an unknown one)
//   B3 a record whose element_id is the site element joins no machine
//   B4 TWIN a record without element_id (before -j) joins as today: by its edge/link field through the name resolution (how edge|resolved)
// Model fixture: core 6.3.0 osf-schemas core630-element-subjects @66e00d7 (fixtures/model/osf-schemas-core630-66e00d7.bundle,
// branch fixture-core630-66e00d7). Hand values: sgm-004 → factory.werk1.sgm.line-a.sgm-004; sgm-08 → factory.werk1.sgm.sgm-workshop.sgm-08;
// sgm-004 ERP alias sgm-04 (machine-identity.json); erp-segment-responses ACTUAL_EQUIPMENT on equipment_ref.
import { test, before, after } from './model-fixture.ts'; // skipped without the internal model fixture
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
import { machineJoins } from '@uns-explorer/views';

const root = join(import.meta.dirname, '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-j5b-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const S4 = 'factory.werk1.sgm.line-a.sgm-004', S8 = 'factory.werk1.sgm.sgm-workshop.sgm-08', SITE = 'factory.werk1';
function hub(recs: { id: string; data: Record<string, unknown>; element_id?: string }[]): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  let at = Date.parse('2026-11-17T21:00:00Z');
  for (const r of recs) {
    const payload = { data: r.data, delivery: 'transactional', entity: 'SegmentResponse', eventType: 'created', id: r.id, profileRef: 'SMProfile-SegmentResponse',
      timestamp: new Date(at).toISOString(), ...(r.element_id !== undefined ? { element_id: r.element_id } : {}) };
    s.ingest({ topic: `business.factory.werk1.SegmentResponse.erp-segment-responses.created.${r.id}`, payload: Buffer.from(JSON.stringify(payload)), receivedAt: at, meta: { stream: 'BUSINESS' } });
    at += 1000;
  }
  return s;
}
const sr = (s: Session, id: string) => machineJoins(s, id)?.groups.find((g) => g.profileId === 'SMProfile-SegmentResponse')?.records ?? [];

test('B1 the record index keeps the envelope element_id', () => {
  const s = hub([{ id: 'RK-1', data: { segment_response_no: 'RK-1', equipment_ref: 'sgm-04' }, element_id: S4 }, { id: 'RK-0', data: { segment_response_no: 'RK-0', equipment_ref: 'sgm-04' } }]);
  const all = s.records()!.all();
  assert.equal(all.find((r) => r.id === 'RK-1')?.elementId, S4);
  assert.equal(all.find((r) => r.id === 'RK-0')?.elementId, undefined);
});

test('B2 element_id decides: joins sgm-004 how element; a record naming sgm-04 but carrying sgm-08\'s element joins sgm-08, not sgm-004', () => {
  const s = hub([
    { id: 'RK-1', data: { segment_response_no: 'RK-1', equipment_ref: 'sgm-04' }, element_id: S4 },
    { id: 'RK-2', data: { segment_response_no: 'RK-2', equipment_ref: 'NAME-THE-MODEL-DOES-NOT-KNOW' }, element_id: S4 },
    { id: 'RK-3', data: { segment_response_no: 'RK-3', equipment_ref: 'sgm-04' }, element_id: S8 },
  ]);
  const a = sr(s, 'sgm-004');
  assert.deepEqual(a.map((r) => [r.id, r.how, r.elementId]).sort(), [['RK-1', 'element', S4], ['RK-2', 'element', S4]]);
  const b = sr(s, 'sgm-08');
  assert.deepEqual(b.map((r) => [r.id, r.how, r.elementId]), [['RK-3', 'element', S8]]);
});

// SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: the site stamp is intended — „an envelope element that is not a machine (it has
// parts / is the site) does not decide“, MCP F13): the site-stamped record joins through its own edge field (sgm-04 → sgm-004), not sgm-08
test('B3 a record carrying the site element joins no machine', () => {
  const s = hub([{ id: 'RK-4', data: { segment_response_no: 'RK-4', equipment_ref: 'sgm-04' }, element_id: SITE }]);
  assert.deepEqual(sr(s, 'sgm-004').map((r) => [r.id, r.how, r.elementId]), [['RK-4', 'edge', S4]]);
  assert.deepEqual(sr(s, 'sgm-08'), []);
});

test('B4 TWIN a record without element_id joins as before (edge field through the name resolution)', () => {
  const s = hub([{ id: 'RK-0', data: { segment_response_no: 'RK-0', equipment_ref: 'sgm-04' } }]);
  const a = sr(s, 'sgm-004');
  assert.deepEqual(a.map((r) => [r.id, r.how, r.elementId]), [['RK-0', 'edge', S4]]);
});
