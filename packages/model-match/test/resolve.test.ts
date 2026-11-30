// UX-P7B oracle: resolveTopic (packages/model-match/src/resolve.ts) — every subject of both hub recordings against the real model at
// unsac/10.3.0 (expected kinds computed here from the model files), and hand-made models for each rule. // per-recording
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, Profile, Instance, Source, JsonObject } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '../src/index.ts';
import type { SubjectPattern } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let patterns: SubjectPattern[];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-resolve-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  patterns = collectPatterns(model, 'werk1');
});
after(() => rmSync(dir, { recursive: true, force: true }));

for (const d of readdirSync(hubRoot).sort()) {
  test(`${d}: every factory subject resolves as the model says, every business subject to its source, unsac subjects are unknown`, () => {
    const w = model.sites.find((s) => s.name === 'werk1')!;
    const subjects = [...new Set(readFileSync(join(hubRoot, d, 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => (JSON.parse(l) as { subject: string }).subject))];
    const seen = new Map<string, number>();
    for (const s of subjects) {
      const r = resolveTopic(s, model, 'werk1', patterns);
      seen.set(r.kind, (seen.get(r.kind) ?? 0) + 1);
      const lv = s.split('.');
      if (lv[0] === 'factory') {
        const inst = w.instances.find((i) => i.id === lv[2]);
        assert.ok(inst, s);
        const prof = model.profiles.find((p) => p.profileId === inst['class'])!;
        const base = lv[4]!.replace(/#\d+$/, '');
        const moved = (prof.json['movedAttributes'] as JsonObject[] | undefined ?? []).find((m) => m['as'] === base);
        const want = prof.properties.some((p) => p.name === base) ? 'property'
          : base.startsWith('deviation_') && prof.constraints.some((c) => `deviation_${c.name}` === base) ? 'decision'
          : moved ? 'moved' : base.startsWith('kpi_') ? 'kpi' : 'unknown';
        assert.equal(r.kind, want, s);
        if (r.kind === 'property' || r.kind === 'decision' || r.kind === 'moved' || r.kind === 'kpi') { assert.equal(r.instance.id, lv[2]); assert.equal(r.profile.profileId, prof.profileId); }
        if (r.kind === 'property') {
          assert.equal(r.property.name, base);
          assert.equal(r.index, /#(\d+)$/.test(lv[4]!) ? Number(/#(\d+)$/.exec(lv[4]!)![1]) : undefined, s);
          assert.equal(r.deliveryMatches, r.property['delivery'] === undefined || r.property['delivery'] === (lv[3] === 'telemetry' ? 'telemetry' : 'transactional'), s);
        }
        if (r.kind === 'moved') { assert.equal(r.attribute, base); assert.equal(r.to, moved!['to']); assert.equal(r.since, moved!['since']); }
        if (r.kind === 'unknown') assert.equal(r.reason, `${base} is no property, rule or moved attribute of ${prof.profileId}`, s);
      } else if (lv[0] === 'business') {
        assert.equal(r.kind, 'record', s);
        if (r.kind !== 'record') continue;
        const src = w.sources.find((x) => x.sourceId === lv[2])!;
        assert.equal(r.source.path, src.path);
        assert.equal(r.profile?.profileId, src.json['profileRef']);
        assert.deepEqual([r.entity, r.eventType, r.id], [lv[3], lv[4], decodeURIComponent(lv[5]!)]);
      } else {
        assert.deepEqual(r, { kind: 'unknown', reason: 'matches no subject pattern of the model' }, s);
      }
    }
    for (const k of ['property', 'decision', 'record', 'unknown']) assert.ok((seen.get(k) ?? 0) >= 1, `${k}: ${seen.get(k) ?? 0}`);
    if (d.endsWith('1123Z')) for (const k of ['moved', 'kpi']) assert.ok((seen.get(k) ?? 0) >= 1, `${k}: ${seen.get(k) ?? 0}`);
  });
}

test('a job order id with %2E is decoded to its key with a dot', () => {
  const r = resolveTopic('business.factory.erp-job-orders.job_order.created.CO-2026-10-22-095700-8995%2E20', model, 'werk1', patterns);
  assert.equal(r.kind, 'record');
  if (r.kind === 'record') assert.equal(r.id, 'CO-2026-10-22-095700-8995.20');
  const bad = resolveTopic('business.factory.erp-job-orders.job_order.created.CO%E0x', model, 'werk1', patterns);
  assert.equal(bad.kind === 'record' && bad.id, 'CO%E0x', 'an id that does not decode stays as it is');
});

// a hand-made model for the rules
const prof = (id: string, json: JsonObject): Profile => ({
  path: `standard/profiles/${id}.json`, profileId: id, json,
  properties: ((json['properties'] as JsonObject[]) ?? []) as Profile['properties'],
  constraints: ((json['constraints'] as JsonObject[]) ?? []) as Profile['constraints'],
});
const inst = (id: string, extra: JsonObject = {}): Instance => ({ id, partOf: null, file: 'sites/s/instances/i.json', ...extra });
const src = (sourceId: string, json: JsonObject): Source => ({ path: `sites/s/sources/rest/${sourceId}.json`, sourceId, json: { sourceId, ...json } });
const M: Model = {
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  convention: { path: 'standard/sync/uns-convention.json', json: { worlds: {
    ot: { sink: { subjectPatterns: { telemetry: 'f.{site}.{machine}.telemetry.{attr}', transactional: 'f.{site}.{machine}.event.{attr}' } } },
    it: { sink: { subjectPatterns: { transactional: 'b.{enterprise}.{sourceId}.{entity}.{eventType}.{id}' } } } } } },
  profiles: [
    prof('P-M', { properties: [{ name: 'temp', delivery: 'telemetry' }, { name: 'state', delivery: 'transactional' }, { name: 'free' }, { name: 'deviation_x' }],
      constraints: [{ name: 'band' }, { name: 'temp' }], movedAttributes: [{ name: 'good', to: 'P-R', as: 'qty_good', since: '3.0.0' }, { name: 'n', to: 'P-R' }] }),
    prof('P-O', { properties: [{ name: 'order_no' }] }),
  ],
  payloads: [], problems: [],
  sites: [{ name: 's', instances: [inst('m1', { class: 'P-M', code: 'c1' }), inst('m2'), inst('m3', { class: 'P-none' })], sources: [src('erp-o', { profileRef: 'P-O' }), src('erp-x', {})], files: [] }],
};
const P = () => collectPatterns(M, 's');
const r = (t: string) => resolveTopic(t, M, 's', P());

test('machine and profile: by instance id, then by code; missing instance, missing class, unknown class', () => {
  assert.equal(r('f.s.m1.telemetry.temp').kind, 'property');
  assert.equal((r('f.s.c1.telemetry.temp') as { instance: Instance }).instance.id, 'm1', 'found by code when no id matches');
  assert.deepEqual(r('f.s.m9.telemetry.temp'), { kind: 'unknown', reason: 'machine m9 is not an instance of sites/s/instances' });
  const noClass = r('f.s.m2.telemetry.temp');
  assert.equal(noClass.kind === 'unknown' && noClass.reason, 'instance m2 has no profile');
  assert.equal(noClass.kind === 'unknown' && noClass.instance?.id, 'm2');
  assert.equal(r('f.s.m3.telemetry.temp').kind === 'unknown' && (r('f.s.m3.telemetry.temp') as { reason: string }).reason, 'instance m3 has no profile', 'class names no loaded profile');
  assert.deepEqual(r('f.s2.m1.telemetry.temp'), { kind: 'unknown', reason: 'matches no subject pattern of the model' }, 'another site');
});

test('property: index, delivery match / mismatch / not declared; property before rule and moved', () => {
  const a = r('f.s.m1.telemetry.temp#3');
  assert.equal(a.kind, 'property');
  if (a.kind === 'property') { assert.equal(a.index, 3); assert.equal(a.deliveryMatches, true); assert.equal(a.property.name, 'temp'); }
  const b = r('f.s.m1.event.temp');
  assert.equal(b.kind === 'property' && b.deliveryMatches, false, 'telemetry property on an event subject');
  assert.equal(b.kind === 'property' && b.index, undefined);
  assert.equal((r('f.s.m1.event.free') as { deliveryMatches: boolean }).deliveryMatches, true, 'no declared delivery');
  assert.equal(r('f.s.m1.event.deviation_x').kind, 'property', 'a property named deviation_x wins over the rule x');
});

test('decision, moved, kpi, unknown', () => {
  const d = r('f.s.m1.event.deviation_band');
  assert.equal(d.kind === 'decision' && d.constraint.name, 'band');
  assert.equal(r('f.s.m1.event.deviation_nope').kind, 'unknown');
  const mv = r('f.s.m1.event.qty_good');
  assert.deepEqual(mv.kind === 'moved' && [mv.attribute, mv.to, mv.since], ['qty_good', 'P-R', '3.0.0']);
  assert.equal(r('f.s.m1.event.good').kind, 'unknown', 'the OLD name is not moved, the new name (as) is');
  assert.equal(r('f.s.m1.event.n').kind, 'unknown', 'a movedAttributes entry without as');
  const k = r('f.s.m1.event.kpi_oee');
  assert.equal(k.kind === 'kpi' && k.name, 'oee');
  const u = r('f.s.m1.event.zz_probe');
  assert.deepEqual(u.kind === 'unknown' && [u.reason, u.instance?.id, u.profile?.profileId], ['zz_probe is no property, rule or moved attribute of P-M', 'm1', 'P-M']);
});

test('records: source and its profile, a source without profileRef, an unknown source', () => {
  const a = r('b.ent.erp-o.order.created.42');
  assert.deepEqual(a.kind === 'record' && [a.source.sourceId, a.profile?.profileId, a.entity, a.eventType, a.id], ['erp-o', 'P-O', 'order', 'created', '42']);
  const b = r('b.ent.erp-x.order.updated.7');
  assert.equal(b.kind === 'record' && b.profile, undefined);
  assert.deepEqual(r('b.ent.erp-z.order.created.1'), { kind: 'unknown', reason: 'source erp-z is not in sites/s/sources' });
});
