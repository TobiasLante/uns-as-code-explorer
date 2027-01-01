// QA review of the nightly of 28.12.2026: a site question's export was called "the whole export" although the Explorer reads the newest records
// of a system, more for the report's period (#698: 30,434 and 18,507 rows of one system); a bold heading of the answer frame showed as a
// bullet without its number (#700)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportNotes, siteExportSearch } from '../src/main/export-lane.ts';
import { answerHtml } from '../src/renderer/stage.ts';

test('#698 the notes of a site export say what was read, and since when for the systems of the period', () => {
  const notes = exportNotes([
    { system: 'erp-a', search: siteExportSearch('2026-12-26T23:00:00.000Z'), rows: 30434, inRecord: 0 },
    { system: 'erp-b', search: siteExportSearch(), rows: 1, inRecord: 0 },
  ]);
  assert.equal(notes, 'erp-a.csv: every record the Explorer read of the system (its newest records, and all since 2026-12-26T23:00Z), no key searched — 30,434 rows\n'
    + 'erp-b.csv: every record the Explorer read of the system (its newest records), no key searched — 1 row\n');
  const handlers = readFileSync(new URL('../src/main/handlers.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(handlers, /\(each whole\)|system export \(whole\)|whole export of the system/, 'nowhere called whole');
  assert.match(handlers, /if \(r\?\.complete === true\) readSince\.set/, 'a period that did not come whole is not called complete');
});

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
test('#700 a bold part of the answer frame is a heading with its number', () => {
  const want = '<h4>1. Short answer</h4><p>It ran.</p><h4>2. Facts</h4><p>x</p>';
  assert.equal(answerHtml('1. **Short answer**\nIt ran.\n\n2. **Facts**\nx', esc), want);
  assert.equal(answerHtml('**1. Short answer**\nIt ran.\n\n**2. Facts**\nx', esc), want);
  assert.equal(answerHtml('1. **first step**\n2. second step', esc), '<ul><li><b>first step</b></li><li>second step</li></ul>', 'TWIN: another list stays one');
});
