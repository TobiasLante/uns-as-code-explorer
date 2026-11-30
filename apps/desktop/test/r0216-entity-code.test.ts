// r0216-entity-code.test.ts — oracle of 0.2.16 R0216-CODE (owner 16.11.2026: "ja, so wie unter entities. das will ich 1:1 auch in den topics
// sehen"). From core 6.2.0 the hub subjects follow the element path — the CODES of the equipment tree (factory.werk1.sgm.line-a.sgm-004…). The
// Entities tree named its nodes by id (sgm-line-a), so Topics and Entities differed at every node whose code is not its id. The tree names a
// node by its code (the path segment) and puts the id beside it when they differ, then the name; data-e (what a click selects) stays the id.
//   C1 a line whose code differs from its id: <b>line-a</b>, the id and the name beside
//   C2 TWIN code equal to the id, or no code at all: as before (<b>id</b> and the name)
//   C3 the main process hands the code of an instance to the renderer (handlers.ts instances(): code when it is a string)
// Written BEFORE the code; never edit it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entityTreeHtml } from '../src/renderer/model-explorer.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const tree = [
  { id: 'factory', code: 'factory', level: 'Enterprise', partOf: null, name: 'Factory' },
  { id: 'sgm', code: 'sgm', level: 'Area', partOf: 'factory' },
  { id: 'sgm-line-a', code: 'line-a', level: 'ProductionLine', partOf: 'sgm', name: 'Linie A' },
  { id: 'sgm-004', code: 'sgm-004', level: 'WorkCell', partOf: 'sgm-line-a', name: 'SGM 04' },
  { id: 'lab', level: 'Area', partOf: 'factory' },
];
const nodeOf = (html: string, id: string): string => { const i = html.indexOf(`data-e="${id}"`); return i < 0 ? '' : html.slice(i, html.indexOf('</li>', i)); };

test('C1 a node whose code differs from its id is named by its code; the id and the name beside it', () => {
  const html = entityTreeHtml(tree as never, '');
  const n = nodeOf(html, 'sgm-line-a');
  assert.ok(n.includes('<b>line-a</b>'), n);
  assert.ok(n.includes('<span class="lvl">sgm-line-a · Linie A</span>'), n);
});
test('C2 TWIN code equal to the id, or no code: named by the id, the name beside, as before', () => {
  const html = entityTreeHtml(tree as never, '');
  assert.ok(nodeOf(html, 'sgm-004').includes('<b>sgm-004</b> <span class="lvl">SGM 04</span>'), nodeOf(html, 'sgm-004'));
  assert.ok(nodeOf(html, 'lab').includes('<b>lab</b> <span class="lvl"></span>'), nodeOf(html, 'lab'));
});
test('C3 the main process hands an instance\'s code to the renderer', () => {
  const s = readFileSync(join(HERE, '..', 'src', 'main', 'handlers.ts'), 'utf8');
  const i = s.indexOf('async instances()'); const body = i < 0 ? '' : s.slice(i, s.indexOf('},', i));
  assert.match(body, /typeof i\['code'\] === 'string' \? \{ code: i\['code'\] \} : \{\}/);
});
