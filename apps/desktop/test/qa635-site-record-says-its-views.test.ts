// QA #635 (nightly on 634ad1e): the morning report said "the site's morning work record came back empty". A site's record holds no entries by
// design: its views name the questions for UNS-as-Code's queries. The files said "0 rows" and nothing else, so an answer read it as a gap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordFiles } from '../src/main/record-files.ts';

const site = { workRecordSpecificationID: 'morning', anchor: { type: 'Site', id: 'werk1' }, entries: [], counts: {}, complete: true, notes: [],
  views: { window: [{ request: { class: 'BdeConfirmation', from: '2026-12-23T23:00:00Z' } }] } };
test('a record of views says so, in its file and in the notes', () => {
  const f = recordFiles(site);
  const json = JSON.parse(f.plant[0]!.text) as { about?: string; views?: unknown };
  for (const said of [json.about ?? '', f.notes.join('\n')]) { assert.match(said, /no entries by design/); assert.match(said, /window/); assert.match(said, /BdeConfirmation/); }
  assert.ok(json.views !== undefined);
});
test('a record with neither entries nor views stays what it is: empty', () => {
  const f = recordFiles({ ...site, views: undefined });
  assert.equal((JSON.parse(f.plant[0]!.text) as { about?: string }).about, undefined);
  assert.doesNotMatch(f.notes.join('\n'), /by design/);
});
test('a record with entries carries no such word', () => {
  const f = recordFiles({ ...site, entries: [{ informationObjectType: 'JobOrder', object: { id: 'J1', sourceId: 'erp' }, path: [], data: { a: 1 } }] });
  assert.doesNotMatch(f.notes.join('\n') + f.plant[0]!.text, /by design/);
});
