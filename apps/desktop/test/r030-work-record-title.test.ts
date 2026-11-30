// QA audit v0.3.0-rc1 (question-paths.ts:23): two copies of the "title of a work record specification" rule disagreed —
// the picker cut at the first ':' ("Shift report 06"), the Use Cases list at the first ': ' ("Shift report 06:00-14:00")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionPaths } from '../src/main/question-paths.ts';
import { workRecordViews } from '../src/main/process-views.ts';

const spec = { workRecordSpecificationID: 'WRS-SHIFT', anchor: 'Machine', description: 'Shift report 06:00-14:00: output per machine', informationObjectTypes: [] };
const model = { profiles: [], sites: [{ name: 'werk1', files: [{ path: 'sites/werk1/work-records/shift.json', json: spec }] }] } as never;

test('a work record specification has one title in the question picker and in the Use Cases list', () => {
  const q = questionPaths(model, 'werk1').find((x) => x.id === 'WRS-SHIFT');
  const v = workRecordViews(model, 'werk1').find((x) => (x as { id?: string }).id === 'WRS-SHIFT') as { title?: string } | undefined;
  assert.equal(q?.title, 'Shift report 06:00-14:00');
  assert.equal(v?.title, 'Shift report 06:00-14:00');
});
