// 0.3.6 (QA journey v0.3.5, breakdown question): "the work record holds 137 of the 164 records" — the record was asked for the 48 hours before
// the stop and held every one of their 137 confirmations; the ERP queried by the machine gave the 27 after the stop too.
//   P1 the fields that date a system's records come from the work record specification's `times`, by the source's profile
//   P2 a record that holds every row of its period is whole; the export keeps all rows, the recipe names both numbers
//   P3 one that misses a row of its period says so, with the period's number
//   P4 without a period, and for a type the specification does not date, every row counts as before
//   O1 a job order that started after the question's period is not the running order of a machine that stopped: the newest confirmation's is;
//      one that started before the end is, and without a period the status alone decides, as before
//   A1 a sentence about the work before "1. Short answer" is no part of the answer; an answer without the heading stays
//   F1 an export file that cannot be opened leaves no folder behind
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { factCheck, keyShortfall, recordTimeFields, userExports } from '../src/main/export-lane.ts';
import { fromFirstPart } from '../src/main/compare-run.ts';
import { EXPORT_ON_DISK_ROWS, systemExports } from '../src/main/compare.ts';

const BDE = 'erp-bde-confirmations', ORD = 'erp-production-orders';
const site = { files: [{ path: 'sites/w/work-records/breakdown.json', json: { workRecordSpecificationID: 'breakdown', times: { BdeConfirmation: 'actual_end_time' } } }],
  sources: [{ sourceId: BDE, json: { profileRef: 'SMProfile-BdeConfirmation' } }, { sourceId: ORD, json: { profileRef: 'SMProfile-ProductionOrder' } }] };
const profiles = [{ profileId: 'SMProfile-BdeConfirmation', json: {} }, { profileId: 'SMProfile-ProductionOrder', json: { kgNodeLabel: 'ProductionOrder' } }];
const from = Date.parse('2026-12-22T16:00:00Z'), to = Date.parse('2026-12-24T16:00:00Z');
const row = (id: string, at: string) => ({ sourceId: BDE, id, data: { machine_ref: 'sgm-04', actual_end_time: at } });
const pool = [row('B0', '2026-12-22T15:59:59Z'), row('B1', '2026-12-22T16:00:00Z'), row('B2', '2026-12-24T15:59:59Z'), row('B3', '2026-12-24T16:00:00Z'),
  { sourceId: ORD, id: 'O1', data: { machine_ref: 'sgm-04', created_at: '2026-01-01T00:00:00Z' } }];
const record = (...ids: string[]) => ({ entries: [...ids.map((id) => ({ informationObjectType: 'BdeConfirmation', object: { id, sourceId: BDE } })), { informationObjectType: 'ProductionOrder', object: { id: 'O1', sourceId: ORD } }] });
const now = Date.parse('2026-12-24T18:00:00Z');
const period = () => ({ from, to, timeField: recordTimeFields(site, profiles, 'breakdown') });

test('P1 the time field per system, from the specification', () => {
  assert.deepEqual([...recordTimeFields(site, profiles, 'breakdown')], [[BDE, 'actual_end_time']]);
  assert.equal(recordTimeFields(site, profiles, 'other').size, 0);
});
test('P2 a record whole in its period is not short', () => {
  const { recipe, files } = userExports([BDE, ORD], ['sgm-04'], now, pool, undefined, period());
  assert.deepEqual(recipe.map((r) => [r.system, r.rows, r.asked]), [[BDE, 4, 2], [ORD, 1, undefined]]);
  assert.equal(files.find((f) => f.name === `${BDE}.csv`)!.rows, 4);
  assert.deepEqual(keyShortfall(record('B1', 'B2'), recipe), []);
});
test('P3 a record that misses a row of its period says so', () => {
  const { recipe } = userExports([BDE, ORD], ['sgm-04'], now, pool, undefined, period());
  assert.deepEqual(keyShortfall(record('B1'), recipe), [`not all entries came: BdeConfirmation: the work record holds 1 of the 2 records ${BDE} gives for "sgm-04" in its period`]);
});
test('P4 without a period every row counts', () => {
  const { recipe } = userExports([BDE, ORD], ['sgm-04'], now, pool);
  assert.equal(recipe[0]!.asked, undefined);
  assert.deepEqual(keyShortfall(record('B1', 'B2'), recipe), [`not all entries came: BdeConfirmation: the work record holds 2 of the 4 records ${BDE} gives for "sgm-04"`]);
});
test('O1 the order the machine stopped on, not the one that started after the stop', () => {
  const rec = (start: string, isa95?: object) => ({ anchor: { type: 'Machine', id: 'sgm-04' }, complete: true, notes: [], ...(isa95 !== undefined ? { isa95 } : {}), entries: [
    { informationObjectType: 'JobOrder', object: { id: 'NEW.10' }, path: [{}], data: { workorder_ref: 'NEW', job_order_no: 'NEW.10', status: 'Running', start_planned: '2026-12-24T14:45:19Z', start_replanned: start, machine_ref: 'sgm-04' } },
    { informationObjectType: 'BdeConfirmation', object: { id: 'B1' }, path: [{}], data: { production_order_no: 'OLD', actual_end_time: '2026-12-24T16:14:50Z', machine_ref: 'sgm-04' } }] });
  const machine = (x: string) => (x === 'sgm-04' ? 'w.sgm-004' : undefined), span = { EffectiveTimestamp: '2026-12-22T16:14:50Z', EffectiveEndDate: '2026-12-24T16:14:50Z' };
  const facts = (r: object) => factCheck('It ran order OLD.', r as Record<string, unknown>, machine).facts.map((f) => [f.label, f.expect, f.hit]);
  assert.deepEqual(facts(rec('2026-12-24T16:45:43Z', span)), [['its last order', 'OLD', true]]);
  assert.deepEqual(facts(rec('2026-12-24T14:45:43Z', span)), [['its running order', 'NEW', false]]);
  assert.deepEqual(facts(rec('2026-12-24T16:45:43Z')), [['its running order', 'NEW', false]]);
});
test('A1 the answer begins with its first part', () => {
  const answer = '1. Short answer\nThe plant ran.\n\n2. Facts\n…';
  assert.equal(fromFirstPart(`Status: the figures are computed and I'm writing the report now.\n\n${answer}`), answer);
  assert.equal(fromFirstPart(`Let me check.\n\n## 1. Short answer\nIt ran.`), '## 1. Short answer\nIt ran.');
  assert.equal(fromFirstPart(`Status.\n\n**1. Short answer**\nIt ran.`), '**1. Short answer**\nIt ran.');
  for (const same of [answer, 'No such heading. It ran.', `${'x'.repeat(900)}\n1. Short answer\nlate`]) assert.equal(fromFirstPart(same), same);
});
test('F1 an export file that cannot be opened leaves no folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ux-r036-')), before = process.env['TMPDIR'];
  process.env['TMPDIR'] = dir;
  try {
    const id = `erp-${'x'.repeat(300)}`;   // longer than a file name may be: the folder is made, the file cannot be opened
    const recs = Array.from({ length: EXPORT_ON_DISK_ROWS }, (_, i) => ({ sourceId: id, id: `R${i}`, label: 'X', data: { a: i }, receivedAt: i }));
    const model = { convention: { json: { worlds: { it: { categories: ['transactional'] } } } }, profiles: [{ profileId: 'P', json: { category: 'transactional' } }], sites: [{ name: 'w', files: [], sources: [{ sourceId: id, path: `sites/w/sources/it/${id}.json`, json: { sourceId: id, sourceType: 'postgresql', profileRef: 'P' } }] }] };
    const session = { records: () => ({ all: () => recs }), topics: () => [], topicCount: () => 0 };
    await assert.rejects(systemExports(session as never, model as never, 'w', undefined, undefined, recs as never), /ENAMETOOLONG/);
    assert.deepEqual(readdirSync(dir), []);
  } finally { if (before === undefined) delete process.env['TMPDIR']; else process.env['TMPDIR'] = before; rmSync(dir, { recursive: true, force: true }); }
});
