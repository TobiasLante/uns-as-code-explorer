// UX-P21A oracle: joinFields / machineJoins / brokenJoins (packages/views/src/joins.ts) — the business records that name a plant
// instance by the reference fields the model declares (source edges to element_id, Link properties of the same name), with the
// names the model gives the instance (id, code, the machine-identity map). The hub recording with the real model at unsac/10.3.0,
// and a hand-made model for every rule.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model, JsonObject } from '@uns-explorer/model-git';
import { createSession } from '@uns-explorer/session';
import type { Session } from '@uns-explorer/session';
import { joinFields, machineJoins, brokenJoins } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let s: Session;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-joins-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.tags()).find((t) => t.name === 'unsac/10.3.0')!);
  s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  s.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    s.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const w = () => model.sites.find((x) => x.name === 'werk1')!;
const src = (id: string) => w().sources.find((x) => x.sourceId === id)!;
const profOf = (id: string) => model.profiles.find((p) => p.profileId === src(id).json['profileRef'])!;

test('real: the reference fields of three sources, read from their edges and profiles', () => {
  // segment responses: the edge ACTUAL_EQUIPMENT names its column machine_id, mapped to equipment_ref
  const seg = src('erp-segment-responses');
  const e = (seg.json['edges'] as JsonObject[]).find((x) => x['targetIdProp'] === 'element_id')!;
  const f = (seg.json['columnMappings'] as JsonObject[]).find((c) => c['column'] === e['fkColumn'])!['smAttribute'] as string;
  assert.equal(f, 'equipment_ref');
  assert.deepEqual(joinFields(model, 'werk1', 'erp-segment-responses').filter((x) => x.kind === 'edge'), [{ field: 'equipment_ref', kind: 'edge', edge: e['type'] }]);
  // BDE confirmations: no edge to a machine; machine_ref is a Link property with refStatus refOnly — a link, with the model's reason
  const bde = joinFields(model, 'werk1', 'erp-bde-confirmations');
  const p = profOf('erp-bde-confirmations').properties.find((x) => x.name === 'machine_ref')!;
  const rs = p['refStatus'] as JsonObject;
  assert.deepEqual(bde, [{ field: 'machine_ref', kind: 'link', refStatus: rs['kind'], reason: rs['reason'] }], 'article_ref is a Link too, but no edge field of the site is called article_ref');
  // job orders: machine_ref is an edge field
  assert.ok(joinFields(model, 'werk1', 'erp-job-orders').some((x) => x.field === 'machine_ref' && x.kind === 'edge'));
  assert.deepEqual(joinFields(model, 'werk1', 'no-such-source'), []);
  assert.deepEqual(joinFields(model, 'nowhere', 'erp-job-orders'), []);
});

test('real: sgm-004 — its BDE confirmations by machine_ref (a link), groups and the newest five; names from the identity map', () => {
  const j = machineJoins(s, 'sgm-004')!;
  assert.deepEqual(j.names, [{ name: 'sgm-004', via: 'id' }], 'code equals the id; the identity entry gives erp sgm-004 again and no alias');
  const recs = s.records()!.all();
  const bde = recs.filter((r) => r.sourceId === 'erp-bde-confirmations' && r.data['machine_ref'] === 'sgm-004').sort((a, b) => b.receivedAt - a.receivedAt || (`${a.sourceId}/${a.id}` < `${b.sourceId}/${b.id}` ? -1 : 1));
  assert.ok(bde.length >= 50, `the recording has ${bde.length} BDE confirmations of sgm-004`);
  const g = j.groups.find((x) => x.profileId === profOf('erp-bde-confirmations').profileId)!;
  assert.equal(g.count, bde.length);
  assert.equal(g.profileName, (profOf('erp-bde-confirmations').json['displayName'] as string | undefined) ?? g.profileId);
  assert.deepEqual(g.records.map((r) => r.key), bde.slice(0, 5).map((r) => `${r.sourceId}/${r.id}`));
  const r0 = g.records[0]!;
  assert.deepEqual([r0.topic, r0.at, r0.value, r0.name, r0.field.field, r0.field.kind, r0.field.refStatus], [bde[0]!.topic, bde[0]!.receivedAt, 'sgm-004', { name: 'sgm-004', via: 'id' }, 'machine_ref', 'link', 'refOnly']);
  assert.deepEqual(r0.data, bde[0]!.data);
  const counts = j.groups.map((x) => x.count);
  assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
  assert.ok(j.groups.length >= 2, 'BDE confirmations and operations responses');
  assert.equal(machineJoins(s, 'no-such-instance'), undefined);
  const bare = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  assert.equal(machineJoins(bare, 'sgm-004'), undefined, 'no model');
});

test('real: broken joins — reference values that name no instance; sgm-04 in the segment responses is one of them', () => {
  const b = brokenJoins(s);
  const sgm04 = b.find((x) => x.sourceId === 'erp-segment-responses' && x.field === 'equipment_ref' && x.value === 'sgm-04')!;
  assert.ok(sgm04, 'the identity map knows no alias sgm-04 at 10.3.0');
  assert.equal(sgm04.kind, 'edge');
  assert.equal(sgm04.count, s.records()!.all().filter((r) => r.sourceId === 'erp-segment-responses' && r.data['equipment_ref'] === 'sgm-04').length);
  assert.ok(b.some((x) => x.sourceId === 'erp-bde-confirmations' && x.field === 'machine_ref' && x.value === 'sgm-09' && x.kind === 'link'));
  assert.ok(!b.some((x) => x.value === 'sgm-004' || x.value === 'cnc-03' || x.value === 'sgm-06'), 'ids and aliases are no broken joins');
  const keys = b.map((x) => `${x.sourceId}\u0000${x.field}`);
  assert.deepEqual(keys, [...keys].sort(), 'by sourceId, then field');
});

// hand-made
const hand = (identity: boolean): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: {} } },
  profiles: [
    { path: 'p1', profileId: 'P-Conf', json: { profileId: 'P-Conf', displayName: 'Confirmation' }, constraints: [], properties: [
      { name: 'order_no' }, { name: 'art', category: 'Link' }, { name: 'mach', category: 'Link', refStatus: { kind: 'refOnly', reason: 'no edge yet' } },
      { name: 'equip', category: 'Link', refStatus: 'odd' }] },
    { path: 'p2', profileId: 'P-Job', json: { profileId: 'P-Job' }, constraints: [], properties: [{ name: 'mach', category: 'Link' }, { name: 'equip' }] },
    { path: 'p3', profileId: 'P-Aaa', json: { profileId: 'P-Aaa', displayName: 7 }, constraints: [], properties: [{ name: 'equip', category: 'Link' }] },
  ],
  sites: [{ name: 's', instances: [
    { id: 'm1', partOf: null, file: 'i', code: 'M-01' }, { id: 'm2', partOf: null, file: 'i', code: 'm2' }, { id: 'mx', partOf: null, file: 'i' }],
  sources: [
    { path: 's1', sourceId: 'conf', json: { sourceId: 'conf', profileRef: 'P-Conf', columnMappings: [{ column: 'o', smAttribute: 'order_no' }] } },
    { path: 's2', sourceId: 'job', json: { sourceId: 'job', profileRef: 'P-Job',
      columnMappings: [{ column: 'mc', smAttribute: 'mach' }, { column: 'eq', smAttribute: 'equip' }, { column: 'zz' }],
      edges: [{ type: 'OTHER', fkColumn: 'o', targetIdProp: 'order_no' }, { type: 'NO_COLUMN', fkColumn: 'gone', targetIdProp: 'element_id' },
        { type: 'RUNS_ON', fkColumn: 'mc', targetIdProp: ['element_id'] }, { type: 'USES', fkColumn: 'eq', targetIdProp: 'element_id' }, { type: 'NO_ATTR', fkColumn: 'zz', targetIdProp: 'element_id' }] } },
    { path: 's3', sourceId: 'aaa', json: { sourceId: 'aaa', profileRef: 'P-Aaa' } },
    { path: 's4', sourceId: 'lost', json: { sourceId: 'lost', profileRef: 'P-Lost' } }],
  files: identity ? [
    { path: 'sites/s/mappings/other.json', json: { mapId: 'other', machines: [{ busMachineId: 'm1', erpMachineRef: 'WRONG' }] } },
    { path: 'sites/s/mappings/machine-identity.json', json: { mapId: 'machine-identity', machines: [
      { busMachineId: 'm1', erpMachineRef: 'ERP-1', erpMachineRefAliases: ['old-1', 'M-01', 7] }, { busMachineId: 'm2', erpMachineRef: 'm2', erpMachineRefAliases: null },
      { busMachineId: 'mx', erpMachineRef: 'ERP-1', mirrorOf: 'm1' }, { busMachineId: 'm1', erpMachineRef: 'ERP-1b' }, 'junk'] } }] : [] }],
  payloads: [], problems: [],
});
const session = (identity: boolean): Session => {
  const b = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  b.setModel(hand(identity), 's');
  return b;
};
const add = (b: Session, sourceId: string, id: string, data: JsonObject, at: number) => b.records()!.add({ topic: `biz.${sourceId}.${id}`, sourceId, eventType: 'created', id, value: { data }, receivedAt: at });

test('hand-made: join fields — edges first (string or array targetIdProp), then Link properties named like an edge field', () => {
  const m = hand(true);
  assert.deepEqual(joinFields(m, 's', 'job'), [{ field: 'mach', kind: 'edge', edge: 'RUNS_ON' }, { field: 'equip', kind: 'edge', edge: 'USES' }],
    'OTHER is no element_id edge, NO_COLUMN has no column mapping, NO_ATTR a mapping without smAttribute; mach is also a Link of P-Job: the edge wins');
  assert.deepEqual(joinFields(m, 's', 'conf'), [{ field: 'mach', kind: 'link', refStatus: 'refOnly', reason: 'no edge yet' }, { field: 'equip', kind: 'link' }],
    'art is a Link but no edge field of the site; refStatus "odd" is no object: neither refStatus nor reason');
  assert.deepEqual(joinFields(m, 's', 'aaa'), [{ field: 'equip', kind: 'link' }]);
  assert.deepEqual(joinFields(m, 's', 'lost'), [], 'a profile not in the model has no Link properties');
});

test('hand-made: names — id, code, the identity entries of this machine (erp, aliases) without repeats; other maps ignored', () => {
  const b = session(true);
  assert.deepEqual(machineJoins(b, 'm1')!.names, [
    { name: 'm1', via: 'id' }, { name: 'M-01', via: 'code' }, { name: 'ERP-1', via: 'erp' }, { name: 'old-1', via: 'alias' }, { name: 'ERP-1b', via: 'erp' }]);
  assert.deepEqual(machineJoins(b, 'm2')!.names, [{ name: 'm2', via: 'id' }], 'code and erp equal the id');
  assert.deepEqual(machineJoins(b, 'mx')!.names, [{ name: 'mx', via: 'id' }, { name: 'ERP-1', via: 'erp' }], 'a mirror shares the erp name');
  assert.deepEqual(machineJoins(session(false), 'm1')!.names, [{ name: 'm1', via: 'id' }, { name: 'M-01', via: 'code' }], 'no identity map');
});

test('hand-made: records — the deciding join field (first with a value), the name it hit, groups by profile, the newest five', () => {
  const b = session(true);
  add(b, 'conf', 'c1', { order_no: 'O1', art: 'm1', mach: 'old-1' }, 10);
  add(b, 'conf', 'c2', { order_no: 'O2', mach: 'nobody', equip: 'M-01' }, 20);
  add(b, 'conf', 'c3', { order_no: 'O3', mach: 5, equip: 'm1' }, 30);
  add(b, 'job', 'j1', { mach: 'ERP-1', equip: 'm1' }, 5);
  for (let i = 0; i < 4; i++) add(b, 'aaa', `a${i}`, { equip: 'm1' }, 40);
  add(b, 'aaa', 'a9', { equip: 'm1' }, 1);
  add(b, 'conf', 'c4', { order_no: 'O4', art: 'm1' }, 50);
  const j = machineJoins(b, 'm1')!;
// SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: a refOnly reference is a value, never a join — MCP F13): a record decided by a
// refOnly Link joins how 'reference' (was 'resolved'), in a group of its own (reference: field, target) beside the joined records of its profile
  assert.deepEqual(j.groups.map((g) => [g.profileId, g.profileName, g.count, g.reference?.field ?? '']), [['P-Aaa', 'P-Aaa', 5, ''], ['P-Conf', 'Confirmation', 1, ''], ['P-Conf', 'Confirmation', 1, 'mach'], ['P-Job', 'P-Job', 1, '']],
    'c4 names m1 only in art (no join field); c2 is decided by mach "nobody" (UX-P22A: unresolved, no next field); displayName 7 is no string');
  const aaa = j.groups[0]!;
  assert.deepEqual(aaa.records.map((r) => r.key), ['aaa/a0', 'aaa/a1', 'aaa/a2', 'aaa/a3', 'aaa/a9'], 'same time: by key; at most 5');
  const conf = [...j.groups[1]!.records, ...j.groups[2]!.records];
  assert.deepEqual(conf.map((r) => [r.key, r.field.field, r.value, r.name.via, r.how]), [['conf/c3', 'equip', 'm1', 'id', 'resolved'], ['conf/c1', 'mach', 'old-1', 'alias', 'reference']],
    'c3: a number is no value, the next field decides');
  const job = j.groups[3]!.records[0]!;
  assert.deepEqual([job.field, job.value, job.name, job.topic, job.eventType, job.at, job.data], [{ field: 'mach', kind: 'edge', edge: 'RUNS_ON' }, 'ERP-1', { name: 'ERP-1', via: 'erp' }, 'biz.job.j1', 'created', 5, { mach: 'ERP-1', equip: 'm1' }]);
  assert.deepEqual([job.how, job.elementId, j.elementId], ['edge', 'M-01', 'M-01'], 'UX-P22A: m1 has no parent, its element_id is its code');
  assert.deepEqual(machineJoins(b, 'mx')!.groups, [], 'UX-P22A: mx has no code, so no element_id — nothing joins on a raw name');
  assert.equal(machineJoins(b, 'mx')!.elementId, undefined);
  assert.deepEqual(machineJoins(b, 'm2')!.groups, []);
});

test('hand-made: broken joins — the deciding value of a record that names no instance, counted; empty and non-string values skipped', () => {
  const b = session(true);
  add(b, 'conf', 'c1', { mach: 'ghost', equip: 'm2' }, 1);
  add(b, 'conf', 'c2', { mach: 'ghost', art: 'ghost' }, 2);
  add(b, 'conf', 'c3', { mach: '', equip: 3 }, 3);
  add(b, 'job', 'j1', { mach: 'old-1', equip: 'zzz' }, 4);
  add(b, 'job', 'j2', { mach: 'ERP-1b', equip: 'aaa' }, 5);
  add(b, 'job', 'j3', { mach: 'm9', equip: 'zzz' }, 6);
  add(b, 'lost', 'l1', { mach: 'ghost' }, 7);
  assert.deepEqual(brokenJoins(b), [
    { sourceId: 'conf', field: 'mach', kind: 'link', value: 'ghost', count: 2 },
    { sourceId: 'job', field: 'mach', kind: 'edge', value: 'm9', count: 1 },
  ], 'UX-P22A: only the deciding field of a record (j1/j2 are decided by mach, which resolves; zzz/aaa in equip are not looked at); art is no join field');
  assert.deepEqual(brokenJoins(createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' })), []);
});
