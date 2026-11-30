// Desktop oracle 0.2.21 "the numbers under each lane" (opt-b3, 18.11.2026). The board sees them, so they are tested. Written after the
// first live run had shown a wrong count ("Cannot be answered:" counted 0), before the fix was trusted.
//   T1 what it says it cannot know: "Cannot be answered", "can't say", "unknown", "not recorded", "no record … that" count; plain text does not
//   T2 ISA-95 relations: distinct edge names (RESPONDS_TO, PART_OF), not every capital word (ERP, MES, CSV, ISA-95)
//   T3 sources: distinct file names (.json, .csv, .md), a path counts by its file name
//   T4 the answer HTML escapes everything Claude writes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerHtml, answerStats } from '../src/renderer/stage.ts';
import { esc } from '../src/renderer/panels.ts';

const lane = (text: string) => ({ lane: 'plant' as const, status: 'done' as const, text, tools: [{ name: 'follow', detail: '', plant: true }, { name: 'Read', detail: '', plant: false }], ms: 88500 });

test('T1 what it says it cannot know', () => {
  const s = answerStats(lane('**Cannot be answered:** which pieces went in. I can\'t say which booking made this lot. The tool is unknown. The link is not recorded. There is no record that names it.'));
  assert.equal(s.unknowns, 5);
  assert.equal(answerStats(lane('The order ran on sgm-006, planned and actual.')).unknowns, 0);
});

test('T2 ISA-95 relations', () => {
  const s = answerStats(lane('SegmentResponse RESPONDS_TO ProductionOrder; Machine PART_OF ProductionLine; again RESPONDS_TO. ERP, MES, CSV and ISA-95 are no relations.'));
  assert.equal(s.relations, 2);
});

test('T3 sources and the rest', () => {
  const s = answerStats(lane('From erp-production-orders.csv and sites/werk1/mappings/machine-identity.json, also plain/erp-production-orders.csv and references/output-format.md.'));
  assert.equal(s.sources, 3);
  assert.equal(s.tools, 2); assert.equal(s.plantTools, 1); assert.equal(s.seconds, 88.5);
});

test('T4 the answer HTML escapes', () => {
  const h = answerHtml('<img src=x onerror=alert(1)> **bold** `code`\n| a | <b> |\n|---|---|\n| 1 | 2 |', esc);
  assert.ok(!/<img|<b> \|/.test(h), h);
  assert.ok(h.includes('&lt;img') && h.includes('<b>bold</b>') && h.includes('<code>code</code>') && h.includes('<table>'));
});
