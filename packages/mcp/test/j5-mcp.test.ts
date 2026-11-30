// MCP oracle 0.7.2-j J5 + owner (opt-b3, 17.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 17.11.2026: "die verbindung beider SEITE IST DIE ELEMENT_ID. auch im explorer" — the MCP answers what the Explorer joins.
//   J1 joinedRecords: a record whose envelope carries element_id joins by it — RecordRef.how 'element', relation "<Entity>.element_id"; its claim
//      basis 'element', file = the source file; the source's own name in data does not decide
//   J2 a record carrying the site element joins no machine; TWIN a record without element_id joins as before (how edge)
//   O1 activeLimits names who owns the recipe and the settings — the file's "owner" verbatim (eval alias-limits-sgm-04 asks "wem gehören sie";
//      opt-81's finding 17.11.): recipe-v4-14-0204-004.json owner "Process Engineering", settings/sgm-08.settings.json owner "Maintenance";
//      a claim per owner naming the file
// Hand values: core 6.3.0 @66e00d7; sgm-004 → factory.werk1.sgm.line-a.sgm-004; sgm-08 → factory.werk1.sgm.sgm-workshop.sgm-08.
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
import type { ModelRef } from '../src/types.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const REF: ModelRef = { branch: 'fixture-core630-66e00d7', commit: '66e00d7', standard: '7.3.0' };
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-mcp-j5-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-core630-66e00d7'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const S4 = 'factory.werk1.sgm.line-a.sgm-004', S8 = 'factory.werk1.sgm.sgm-workshop.sgm-08';
function hub(recs: { id: string; equipment_ref: string; element_id?: string }[]): Session {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  let at = Date.parse('2026-11-17T21:00:00Z');
  for (const r of recs) {
    const payload = { data: { segment_response_no: r.id, equipment_ref: r.equipment_ref }, delivery: 'transactional', entity: 'SegmentResponse', eventType: 'created', id: r.id,
      timestamp: new Date(at).toISOString(), ...(r.element_id ? { element_id: r.element_id } : {}) };
    s.ingest({ topic: `business.factory.werk1.SegmentResponse.erp-segment-responses.created.${r.id}`, payload: Buffer.from(JSON.stringify(payload)), receivedAt: at, meta: { stream: 'BUSINESS' } });
    at += 1000;
  }
  return s;
}
const refs = (ctx: ReturnType<typeof createUnsContext>, m: string) => ctx.joinedRecords(m).result?.groups.find((g) => g.profileId === 'SMProfile-SegmentResponse')?.records ?? [];

test('J1 a record carrying element_id joins by it: how element, relation SegmentResponse.element_id, claim basis element', () => {
  const ctx = createUnsContext(hub([{ id: 'RK-1', equipment_ref: 'sgm-04', element_id: S8 }]), REF);
  assert.deepEqual(refs(ctx, 'sgm-004'), [], 'the name sgm-04 in data does not decide');
  const r = refs(ctx, 'sgm-08');
  assert.deepEqual(r.map((x) => [x.id, x.how, x.relation]), [['RK-1', 'element', 'SegmentResponse.element_id']]);
  const a = ctx.joinedRecords('sgm-08');
  assert.ok(a.claims.some((c) => c.basis === 'element' && c.relation === 'SegmentResponse.element_id' && c.file === 'sites/werk1/sources/rest/erp-segment-responses.json'), JSON.stringify(a.claims));
});

test('J2 the site element joins no machine; TWIN without element_id: how edge as before', () => {
  const ctx = createUnsContext(hub([{ id: 'RK-2', equipment_ref: 'sgm-04', element_id: 'factory.werk1' }, { id: 'RK-0', equipment_ref: 'sgm-04' }]), REF);
  // SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: „an envelope element that is not a machine (it has parts / is the site) does not
  // decide“, MCP F13): the site-stamped RK-2 joins through its own edge field like RK-0
  assert.deepEqual(refs(ctx, 'sgm-004').map((x) => [x.id, x.how, x.relation]).sort(), [['RK-0', 'edge', 'SegmentResponse ACTUAL_EQUIPMENT Machine'], ['RK-2', 'edge', 'SegmentResponse ACTUAL_EQUIPMENT Machine']]);
});

test('O1 activeLimits names the owner of the recipe and of the settings, from the files', () => {
  const ctx = createUnsContext(hub([]), REF);
  const a = ctx.activeLimits('sgm-08', { article: '_V4_14-0204-004' });
  assert.equal(a.result?.recipe?.owner, 'Process Engineering');
  assert.equal(a.result?.settings?.owner, 'Maintenance');
  assert.ok(a.claims.some((c) => /Process Engineering/.test(c.statement) && c.file === 'sites/werk1/recipes/recipe-v4-14-0204-004.json'), 'a claim names the recipe owner and its file');
  assert.ok(a.claims.some((c) => /Maintenance/.test(c.statement) && c.file === 'sites/werk1/settings/sgm-08.settings.json'), 'a claim names the settings owner and its file');
});
