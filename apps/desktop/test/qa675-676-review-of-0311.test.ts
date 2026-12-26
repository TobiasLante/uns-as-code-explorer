// QA review of 0.3.11 (#675 #676, 26.12.2026): the evaluation did not count "only one of the 30 inspection lots … names this lot" as one lot, and the
// Close button of What's new was cut off in a window of 1008 × 703
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { factCheck } from '../src/main/export-lane.ts';

const inspection = { informationObjectType: 'InspectionLot', object: { id: 'QMLOT-A-1' }, data: { inspection_lot: 'QMLOT-A-1', material_lot: 'LOT-7', decision: 'ACCEPT' } };
const oneLot = (text: string) => factCheck(text, { anchor: { type: 'MaterialLot', id: 'LOT-7' }, entries: [inspection] }, () => undefined).facts.find((f) => f.label === 'number of inspection lots')?.hit;
test('#675 "only one of the 30 inspection lots, …, names this lot" states one inspection lot', () => {
  assert.equal(oneLot('Only one of the 30 inspection lots, QMLOT-A-1 (accepted), names this lot.'), true);
  assert.equal(oneLot('Exactly 1 of the 30 inspection lots, QMLOT-A-1, names LOT-7 itself.'), true);
  assert.equal(oneLot('Three of the 30 inspection lots, among them QMLOT-A-1, name this lot.'), false, 'TWIN: another number');
  assert.equal(oneLot('One of the 30 inspection lots, QMLOT-A-1, does not name this lot.'), false, 'TWIN: denied');
});

test('#676 the buttons of a long dialog stay in sight', () => {
  const css = readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.wn-foot \{ position: sticky; bottom: 0; background: var\(--card\);/);
  assert.match(css, /\.whatsnew \{[^}]*padding: 20px 22px 0;/, 'no gap under the footer the text shows through');
});
