// UX-P22A oracle: the machine joins on element_id (core 6.0.0, owner 24.09.: the machine key is element_id = the instance codes along
// the partOf chain of sites/<site>/instances, joined by "."). A record's machine reference is RESOLVED to an instance through the names
// the model gives it (id, code, machine-identity: erpMachineRef + aliases) and joins on that instance's element_id: by an edge of the
// source to element_id first ("edge"), by a Link value (refOnly) only when no edge field carries a value ("resolved"); a value that
// resolves nowhere is "unresolved" (brokenJoins) and joins nothing. The real model core600 @dcf73d8 (fixtures/model/osf-schemas-core600-dcf73d8.bundle, a thin
// bundle on osf-schemas.bundle) with the hub recording, records written for cnc-002 with the names of machine-identity.json, and hand-made
// models for every rule.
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
import { machineJoins, brokenJoins, elementIdOf } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const hubRoot = join(root, 'fixtures', 'hub');
let dir = '';
let model: Model;
let hub: Session;
const bare = () => createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-joins600-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  const repo = openRepo(dir);
  const v = (await repo.branch('fixture-core600-dcf73d8'))!;
  assert.ok(v.commit.startsWith('dcf73d8'), 'the fixture is core600 @dcf73d8');
  model = await loadModel(repo, v);
  hub = bare();
  hub.setModel(model, 'werk1');
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; stream: string; data: string; encoding: string; time: string };
    hub.ingest({ topic: r.subject, payload: Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8'), receivedAt: Date.parse(r.time), meta: { stream: r.stream } });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const w = () => model.sites.find((x) => x.name === 'werk1')!;
const src = (id: string) => w().sources.find((x) => x.sourceId === id)!;
const attrOf = (sourceId: string, column: string) => (src(sourceId).json['columnMappings'] as JsonObject[]).find((c) => c['column'] === column)!['smAttribute'];
const add = (b: Session, sourceId: string, id: string, data: JsonObject, at: number) => b.records()!.add({ topic: `business.factory.${sourceId}.x.created.${id}`, sourceId, eventType: 'created', id, value: { data }, receivedAt: at });

test('real core600: element_id is the codes of the partOf chain, top down, joined by "."', () => {
  assert.equal(elementIdOf(model, 'werk1', 'cnc-002'), 'factory.werk1.cnc.line-a.cnc-002');
  assert.equal(elementIdOf(model, 'werk1', 'sgm-004'), 'factory.werk1.sgm.line-a.sgm-004');
  assert.equal(elementIdOf(model, 'werk1', 'factory'), 'factory');
  assert.equal(elementIdOf(model, 'werk1', 'no-such-instance'), undefined);
  assert.equal(elementIdOf(model, 'nowhere', 'cnc-002'), undefined);
});

test('real core600: cnc-002 — header: element_id, every known name with its origin, the evidence date of machine-identity.json', () => {
  const j = machineJoins(withCnc002(), 'cnc-002')!;
  assert.equal(j.elementId, 'factory.werk1.cnc.line-a.cnc-002');
  assert.deepEqual(j.names, [{ name: 'cnc-002', via: 'id' }, { name: 'cnc-02', via: 'alias' }], 'the names a record value may carry: code and erp equal the id');
  assert.deepEqual(j.identity, [
    { name: 'cnc-002', via: 'bus' }, { name: 'cnc-002', via: 'code' }, { name: 'cnc-002', via: 'erp' }, { name: 'cnc-02', via: 'alias' },
    { name: 'CNC-02', via: 'opcua' }], 'machineName CNC-02 of opcua-cnc-002-event and -telemetry: once');
  assert.equal(j.evidenceOn, '2026-07-29');
});

// records for cnc-002 as the ERP writes them (machine-identity.json evidence: /api/confirmations machine_no cnc-002, /api/operations machine_id cnc-02)
function withCnc002(): Session {
  const b = bare();
  b.setModel(model, 'werk1');
  add(b, 'erp-bde-confirmations', 'BDE-1', { confirmation_no: 'BDE-1', machine_ref: 'cnc-002' }, 30);
  add(b, 'erp-bde-confirmations', 'BDE-2', { confirmation_no: 'BDE-2', machine_ref: 'cnc-002' }, 10);
  add(b, 'erp-segment-responses', 'SR-1', { segment_response_no: 'SR-1', equipment_ref: 'cnc-02' }, 20);
  add(b, 'erp-bde-confirmations', 'BDE-3', { confirmation_no: 'BDE-3', machine_ref: 'CNC-02' }, 40);
  add(b, 'erp-segment-responses', 'SR-2', { segment_response_no: 'SR-2', equipment_ref: 'cnc-2' }, 50);
  return b;
}

// SPEC CHANGE (opt-b3, 19.11.2026; opt-81 decision 19.11.: a refOnly reference is a value, never a join — MCP F13): a record decided by a
// refOnly Link joins how 'reference' (was 'resolved'), in a group of its own (reference: field, target) beside the joined records of its profile
test('real core600: cnc-002 — BDE machine_no "cnc-002" and operations machine_id "cnc-02" under ONE element_id, each row says how it joined', () => {
  assert.equal(attrOf('erp-bde-confirmations', 'machine_no'), 'machine_ref', 'machine_no of the source is the record field machine_ref');
  assert.equal(attrOf('erp-segment-responses', 'machine_id'), 'equipment_ref', 'machine_id of the source is the record field equipment_ref');
  const b = withCnc002();
  const j = machineJoins(b, 'cnc-002')!;
  const rows = j.groups.flatMap((g) => g.records);
  assert.deepEqual(rows.map((r) => [r.key, r.elementId, r.how, r.field.field, r.field.edge ?? r.field.refStatus, r.value, r.name.via]).sort(), [
    ['erp-bde-confirmations/BDE-1', 'factory.werk1.cnc.line-a.cnc-002', 'reference', 'machine_ref', 'refOnly', 'cnc-002', 'id'],
    ['erp-bde-confirmations/BDE-2', 'factory.werk1.cnc.line-a.cnc-002', 'reference', 'machine_ref', 'refOnly', 'cnc-002', 'id'],
    ['erp-segment-responses/SR-1', 'factory.werk1.cnc.line-a.cnc-002', 'edge', 'equipment_ref', 'ACTUAL_EQUIPMENT', 'cnc-02', 'alias'],
  ], 'BDE: machine_ref is refOnly (no edge in BdeConfirmation) — resolved; SR: the edge ACTUAL_EQUIPMENT to element_id');
  assert.deepEqual(j.groups.map((g) => [g.profileId, g.count, g.entity]), [['SMProfile-BdeConfirmation', 2, 'BdeConfirmation'], ['SMProfile-SegmentResponse', 1, 'SegmentResponse']],
    'the entity token of the subject column is the kgNodeLabel, not a snake_case name');
  assert.deepEqual(rows.map((r) => r.eventType), ['created', 'created', 'created']);
  // never on the raw string: the OPC UA machineName and a mistyped name resolve nowhere
  assert.deepEqual(brokenJoins(b), [
    { sourceId: 'erp-bde-confirmations', field: 'machine_ref', kind: 'link', value: 'CNC-02', count: 1 },
    { sourceId: 'erp-segment-responses', field: 'equipment_ref', kind: 'edge', value: 'cnc-2', count: 1 },
  ], 'machineName is a header name, not an ERP name of machine-identity.json');
});

test('real core600 + hub recording: sgm-004 — BDE by refOnly value, segment responses by ACTUAL_EQUIPMENT on alias sgm-04, one element_id', () => {
  const j = machineJoins(hub, 'sgm-004')!;
  const recs = hub.records()!.all();
  const n = (sourceId: string, field: string, v: string) => recs.filter((r) => r.sourceId === sourceId && r.data[field] === v).length;
  const g = (pid: string) => j.groups.find((x) => x.profileId === pid)!;
  assert.ok(n('erp-bde-confirmations', 'machine_ref', 'sgm-004') >= 50);
  assert.equal(g('SMProfile-BdeConfirmation').count, n('erp-bde-confirmations', 'machine_ref', 'sgm-004'));
  assert.ok(n('erp-segment-responses', 'equipment_ref', 'sgm-04') >= 1, 'the recording names sgm-004 in its segment responses as sgm-04');
  assert.equal(g('SMProfile-SegmentResponse').count, n('erp-segment-responses', 'equipment_ref', 'sgm-04') + n('erp-segment-responses', 'equipment_ref', 'sgm-004'));
  for (const grp of j.groups) for (const r of grp.records) assert.equal(r.elementId, 'factory.werk1.sgm.line-a.sgm-004', r.key);
  assert.ok(g('SMProfile-BdeConfirmation').records.every((r) => r.how === 'reference' && r.field.refStatus === 'refOnly'));
  assert.equal(g('SMProfile-BdeConfirmation').entity, 'BdeConfirmation', 'the hub subject says bde_confirmation (older UNSaC); the model says BdeConfirmation');
  assert.equal(g('SMProfile-SegmentResponse').entity, 'SegmentResponse');
  assert.ok(g('SMProfile-SegmentResponse').records.every((r) => r.how === 'edge' && r.field.edge === 'ACTUAL_EQUIPMENT'));
  assert.deepEqual(j.identity.find((x) => x.via === 'opcua'), { name: 'Spritzgussmaschine sgm-04', via: 'opcua' });
  const broken = brokenJoins(hub);
  assert.ok(!broken.some((x) => x.value === 'sgm-04' || x.value === 'sgm-004'), 'sgm-04 is an alias at core600 (unresolved at 10.3.0)');
});

// hand-made
const hand = (): Model => ({
  tag: { name: 'unsac/1.0.0', version: '1.0.0', commit: 'c', date: 'd', author: 'a', subject: 's' },
  contract: { path: 'c', json: { nodes: {} } },
  profiles: [
    { path: 'p1', profileId: 'P-Conf', json: { profileId: 'P-Conf' }, constraints: [], properties: [{ name: 'mach', category: 'Link', refStatus: { kind: 'refOnly' } }, { name: 'equip', category: 'Link' }] },
    { path: 'p2', profileId: 'P-Job', json: { profileId: 'P-Job' }, constraints: [], properties: [{ name: 'mach', category: 'Link' }] },
  ],
  sites: [{ name: 's', instances: [
    { id: 'top', partOf: null, file: 'i', code: 'T' }, { id: 'm1', partOf: 'top', file: 'i', code: 'M1' }, { id: 'm2', partOf: 'top', file: 'i', code: 'M2' },
    { id: 'nocode', partOf: 'top', file: 'i' }, { id: 'under', partOf: 'nocode', file: 'i', code: 'U' }, { id: 'lost', partOf: 'gone', file: 'i', code: 'L' },
    { id: 'ca', partOf: 'cb', file: 'i', code: 'CA' }, { id: 'cb', partOf: 'ca', file: 'i', code: 'CB' }],
  sources: [
    { path: 's1', sourceId: 'conf', json: { sourceId: 'conf', profileRef: 'P-Conf' } },
    { path: 's2', sourceId: 'job', json: { sourceId: 'job', profileRef: 'P-Job', columnMappings: [{ column: 'mc', smAttribute: 'mach' }, { column: 'eq', smAttribute: 'equip' }],
      edges: [{ type: 'RUNS_ON', fkColumn: 'mc', targetIdProp: 'element_id' }, { type: 'USES', fkColumn: 'eq', targetIdProp: 'element_id' }] } },
    { path: 's3', sourceId: 'ua-m1', json: { sourceId: 'ua-m1', sourceType: 'opcua', instanceRef: 'm1', machineName: 'Machine One' } },
    { path: 's4', sourceId: 'ua-m1b', json: { sourceId: 'ua-m1b', sourceType: 'opcua', instanceRef: 'm1', machineName: 'Machine One' } },
    { path: 's5', sourceId: 'ua-m1c', json: { sourceId: 'ua-m1c', sourceType: 'opcua', instanceRef: 'm1', machineName: 7 } },
    { path: 's6', sourceId: 'ua-m2', json: { sourceId: 'ua-m2', sourceType: 'opcua', instanceRef: 'm2', machineName: 'Machine One' } }],
  files: [{ path: 'sites/s/mappings/machine-identity.json', json: { mapId: 'machine-identity', machines: [
    { busMachineId: 'm1', erpMachineRef: 'E1', erpMachineRefAliases: ['e-1'], evidence: { measured: 'x' } },
    { busMachineId: 'm1', erpMachineRef: 'E1', erpMachineRefAliases: ['e-01'], evidence: { on: '2026-01-02' } },
    { busMachineId: 'm1', erpMachineRef: 'E1x', evidence: { on: '2026-09-09' } },
    { busMachineId: 'm2', erpMachineRef: 'M2', evidence: 'junk' }] } }] }],
  payloads: [], problems: [],
});
const session = (): Session => { const b = bare(); b.setModel(hand(), 's'); return b; };

test('hand-made: elementIdOf — a missing code, a missing parent or a cycle anywhere on the chain: no element_id', () => {
  const m = hand();
  assert.deepEqual(['top', 'm1', 'nocode', 'under', 'lost', 'ca', 'cb'].map((id) => elementIdOf(m, 's', id)), ['T', 'T.M1', undefined, undefined, undefined, undefined, undefined]);
});

test('hand-made: identity — bus, code, then per identity entry erp and aliases, then OPC UA machineNames; each (name, via) once; evidence', () => {
  const j = machineJoins(session(), 'm1')!;
  assert.deepEqual(j.identity, [
    { name: 'm1', via: 'bus' }, { name: 'M1', via: 'code' }, { name: 'E1', via: 'erp' }, { name: 'e-1', via: 'alias' }, { name: 'e-01', via: 'alias' },
    { name: 'E1x', via: 'erp' }, { name: 'Machine One', via: 'opcua' }], 'machineName 7 is no string; ua-m2 belongs to m2');
  assert.equal(j.evidenceOn, '2026-01-02', 'the first entry whose evidence.on is a string');
  const j2 = machineJoins(session(), 'm2')!;
  assert.deepEqual(j2.identity, [{ name: 'm2', via: 'bus' }, { name: 'M2', via: 'code' }, { name: 'M2', via: 'erp' }, { name: 'Machine One', via: 'opcua' }]);
  assert.equal(j2.evidenceOn, undefined);
  assert.deepEqual(machineJoins(session(), 'nocode')!.identity, [{ name: 'nocode', via: 'bus' }]);
});

test('hand-made: the deciding field — the first edge field with a value; a Link value only when no edge field has one; unresolved joins nothing', () => {
  const b = session();
  add(b, 'job', 'j1', { mach: 'e-01', equip: 'M2' }, 1);   // edge mach resolves to m1 (alias): equip is not looked at
  add(b, 'job', 'j2', { mach: 'ghost', equip: 'M1' }, 2);  // edge mach unresolved: no fallback to equip
  add(b, 'job', 'j3', { mach: '', equip: 'M2' }, 3);       // mach empty: equip decides, m2 by its code
  add(b, 'conf', 'c1', { mach: 'E1x', equip: 'M2' }, 4);   // no edge field in conf: the Link mach decides, m1 by its second ERP name
  add(b, 'conf', 'c2', { equip: 'm2' }, 5);                // Link equip, no refStatus
  add(b, 'conf', 'c3', { mach: 'Machine One' }, 6);        // a machineName is no record name
  add(b, 'conf', 'c4', { mach: 'U' }, 7);                  // 'under' has no element_id: U names an instance but joins nothing, and is no broken join
  const row = (id: string) => machineJoins(b, id)!.groups.flatMap((g) => g.records).map((r) => [r.key, r.how, r.field.field, r.value, r.name.via, r.elementId]);
  assert.deepEqual(machineJoins(b, 'm1')!.groups.map((g) => g.entity), ['P-Conf', 'P-Job'], 'no kgNodeLabel: the profileId');
  assert.deepEqual(row('m1'), [['conf/c1', 'reference', 'mach', 'E1x', 'erp', 'T.M1'], ['job/j1', 'edge', 'mach', 'e-01', 'alias', 'T.M1']]);
  assert.deepEqual(row('m2'), [['conf/c2', 'resolved', 'equip', 'm2', 'id', 'T.M2'], ['job/j3', 'edge', 'equip', 'M2', 'code', 'T.M2']]);
  assert.deepEqual(machineJoins(b, 'under')!.groups, []);
  assert.equal(machineJoins(b, 'under')!.elementId, undefined);
  assert.deepEqual(brokenJoins(b), [
    { sourceId: 'conf', field: 'mach', kind: 'link', value: 'Machine One', count: 1 },
    { sourceId: 'job', field: 'mach', kind: 'edge', value: 'ghost', count: 1 },
  ]);
});
