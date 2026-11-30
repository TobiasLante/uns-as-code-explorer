// 0.3.0 P3 · view D (owner 27.11.2026 "canvas freigegeben", board D-all): every class of the model in the three layers — Use Cases,
// Process context, Resource context — one chip each; a click lights the class and everything it connects to, in every layer, and the
// links are told in words beside it. Layers are not folders: Work Record sits under operations in the git but in Use Cases here, the
// Resource Relationship Network under operations but in the Resource context.
//   L1 every profile of the map appears exactly once, as a chip that opens it (data-p)
//   L2 the table decides the group: WorkRecord → Use Cases · Work records; ResourceRelationshipNetwork → Resource context · RRN;
//      JobOrder → Process context · Order and dispatch
//   L3 a class the table does not know goes to "New in the model" in the layer of its domain (equipment → Resource, intelligence → Use Cases)
//   L4 neighbours: both directions, the class itself never, each (direction, relation, class) once, in the map's order
//   L5 focus: the picked chip is "picked", its neighbours "near", the rest "far"; a group says "n of m connected"
//   L6 every text from the model is escaped
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelMap, MapCard, Domain } from '@uns-explorer/ontology';
import { layersHtml, layerNeighbors, layerOf, linksInWordsHtml, shortName } from '../src/renderer/layers.ts';

const card = (profileId: string, name = profileId.replace('SMProfile-', '')): MapCard => ({ profileId, name, attributes: 1, abstract: false });
const dom = (domain: Domain, ...cards: MapCard[]) => ({ domain, columns: [{ name: domain, cards }] });
const MAP: ModelMap = {
  domains: [
    dom('equipment', card('SMProfile-Machine', 'Machine'), card('SMProfile-NewTool', 'New tool')),
    dom('operations', card('SMProfile-WorkRecord', 'Work Record'), card('SMProfile-ResourceRelationshipNetwork', 'Resource network'), card('SMProfile-JobOrder', 'Job Order')),
    dom('intelligence', card('SMProfile-Brandnew', 'Brand <new>')),
  ],
  links: [
    { from: 'SMProfile-JobOrder', to: 'SMProfile-Machine', type: 'ACTUAL_EQUIPMENT', kind: 'contract' },
    { from: 'SMProfile-JobOrder', to: 'SMProfile-Machine', type: 'ACTUAL_EQUIPMENT', kind: 'contract' },
    { from: 'SMProfile-WorkRecord', to: 'SMProfile-JobOrder', type: 'RECORDS', kind: 'contract' },
    { from: 'SMProfile-JobOrder', to: 'SMProfile-JobOrder', type: 'PARENT', kind: 'contract' },
  ],
  counts: { profiles: 6, properties: 6, withoutProperties: 0, relationships: 4, entities: 0 },
};
const chips = (html: string) => [...html.matchAll(/<button[^>]*class="lx-chip[^"]*"[^>]*data-p="([^"]+)"/g)].map((m) => m[1]);

test('L1 every profile once, as a chip that opens it', () => {
  const ids = chips(layersHtml(MAP, ''));
  assert.deepEqual([...ids].sort(), ['SMProfile-Brandnew', 'SMProfile-JobOrder', 'SMProfile-Machine', 'SMProfile-NewTool', 'SMProfile-ResourceRelationshipNetwork', 'SMProfile-WorkRecord']);
});

test('L2 the table decides group and layer, not the folder', () => {
  assert.deepEqual(layerOf('SMProfile-WorkRecord', 'operations'), { layer: 'uc', group: 'wr' });
  assert.deepEqual(layerOf('SMProfile-ResourceRelationshipNetwork', 'operations'), { layer: 'rc', group: 'rrn' });
  assert.deepEqual(layerOf('SMProfile-JobOrder', 'operations'), { layer: 'pc', group: 'exec' });
  const html = layersHtml(MAP, '');
  const band = (key: string) => html.slice(html.indexOf(`data-layer="${key}"`), html.indexOf('</section>', html.indexOf(`data-layer="${key}"`)));
  assert.ok(band('uc').includes('data-p="SMProfile-WorkRecord"'), 'Work Record in Use Cases');
  assert.ok(band('rc').includes('data-p="SMProfile-ResourceRelationshipNetwork"'), 'RRN in the Resource context');
  assert.ok(!band('pc').includes('data-p="SMProfile-WorkRecord"'));
});

test('L3 a class the table does not know: "New in the model" in the layer of its domain', () => {
  assert.deepEqual(layerOf('SMProfile-NewTool', 'equipment'), { layer: 'rc', group: 'new' });
  assert.deepEqual(layerOf('SMProfile-Brandnew', 'intelligence'), { layer: 'uc', group: 'new' });
  assert.deepEqual(layerOf('SMProfile-Other', 'batch'), { layer: 'pc', group: 'new' });
  const html = layersHtml(MAP, '');
  assert.match(html, /New in the model/);
});

test('L4 neighbours: both directions, never itself, each once', () => {
  assert.deepEqual(layerNeighbors(MAP.links, 'SMProfile-JobOrder'), [
    { dir: 'out', type: 'ACTUAL_EQUIPMENT', id: 'SMProfile-Machine' },
    { dir: 'in', type: 'RECORDS', id: 'SMProfile-WorkRecord' },
  ]);
  assert.deepEqual(layerNeighbors(MAP.links, 'SMProfile-Machine'), [{ dir: 'in', type: 'ACTUAL_EQUIPMENT', id: 'SMProfile-JobOrder' }]);
  assert.deepEqual(layerNeighbors(MAP.links, ''), []);
});

test('L5 focus: picked, near, far, and the count per group', () => {
  const html = layersHtml(MAP, 'SMProfile-JobOrder');
  const cls = (id: string) => new RegExp(`class="lx-chip ([a-z]+)"[^>]*data-p="${id}"`).exec(html)?.[1];
  assert.equal(cls('SMProfile-JobOrder'), 'picked');
  assert.equal(cls('SMProfile-Machine'), 'near');
  assert.equal(cls('SMProfile-WorkRecord'), 'near');
  assert.equal(cls('SMProfile-NewTool'), 'far');
  assert.match(html, /1 of 1 connected/);   // Work records: Work Record
  assert.equal(chips(layersHtml(MAP, '')).length, 6);
  assert.ok(!/class="lx-chip (picked|near|far)"/.test(layersHtml(MAP, '')), 'nothing picked: no focus classes');
  const words = linksInWordsHtml(MAP, 'SMProfile-JobOrder');
  assert.match(words, /ACTUAL_EQUIPMENT/);
  assert.match(words, /data-p="SMProfile-Machine"/);
  assert.match(words, /Resource context/);
});

test('L7 the chip shows the short name, the title the full one', () => {
  assert.equal(shortName('Production Order (manufacturing order / OperationsRequest — PLAN/target)'), 'Production Order');
  assert.equal(shortName('(odd) name'), '(odd) name');
  assert.equal(shortName('Job Order'), 'Job Order');
});

test('L6 escaped', () => {
  const html = layersHtml(MAP, '');
  assert.ok(html.includes('title="Brand &lt;new&gt; · SMProfile-Brandnew"'), 'the full name, escaped, is the title');
  assert.ok(!html.includes('Brand <new>'));
  assert.ok(linksInWordsHtml({ ...MAP, links: [{ from: 'SMProfile-Brandnew', to: 'SMProfile-Machine', type: 'X', kind: 'contract' }] }, 'SMProfile-Brandnew').includes('Brand &lt;new&gt;'));
});

// the toggle (owner 27.11.2026 "können wir im explorer zwei ansichten machen (toggle) ISA-95 und schichtmodell?" — "das passt"):
//   N1 view 'norm': bands in the norm's order — ISA-95 Part 2, Part 4, ISA-88, extensions; groups by folder; every class once
//   N2 a class's own layer field (0.3.0 P1) wins over the table; the table's group stays when it is the same layer
//   N3 normOf: ISA-88 before ISA-95, a part, else an extension
import { normOf } from '../src/renderer/layers.ts';
const NORM_MAP: ModelMap = {
  domains: [
    dom('equipment', { ...card('SMProfile-Machine', 'Machine'), norm: { standard: 'ISA-95', part: 2 } }),
    dom('operations', { ...card('SMProfile-WorkRecord', 'Work Record'), norm: { standard: 'ISA-95', part: 4 } }, { ...card('SMProfile-JobOrder', 'Job Order'), norm: { standard: 'ISA-95', part: 4 } },
      { ...card('SMProfile-Customer', 'Customer'), layer: 'use-case' }),
    dom('batch', { ...card('SMProfile-ControlRecipe', 'Control recipe'), norm: { standard: 'ISA-88', part: 2 } }),
  ],
  links: [], counts: { profiles: 5, properties: 5, withoutProperties: 0, relationships: 0, entities: 0 },
};

test('N1 the norm view: ISA-95 Part 2, Part 4, ISA-88, extensions; every class once', () => {
  const html = layersHtml(NORM_MAP, '', 'norm');
  const bands = [...html.matchAll(/data-layer="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(bands, ['p2', 'p4', 'isa88', 'ext']);
  assert.deepEqual(chips(html).sort(), ['SMProfile-ControlRecipe', 'SMProfile-Customer', 'SMProfile-JobOrder', 'SMProfile-Machine', 'SMProfile-WorkRecord']);
  const band = (key: string) => html.slice(html.indexOf(`data-layer="${key}"`), html.indexOf('</section>', html.indexOf(`data-layer="${key}"`)));
  assert.ok(band('p4').includes('SMProfile-WorkRecord') && band('p4').includes('SMProfile-JobOrder'), 'Work Record is ISA-95 Part 4 here');
  assert.ok(band('ext').includes('SMProfile-Customer'));
  assert.match(band('p4'), /<b>Operations<\/b>/);
  assert.equal(chips(layersHtml(NORM_MAP, '')).length, 5, 'the layers view shows the same classes');
});

test('N2 the model\'s own layer field wins over the table', () => {
  assert.deepEqual(layerOf('SMProfile-Customer', 'operations', 'use-case'), { layer: 'uc', group: 'new' });
  assert.deepEqual(layerOf('SMProfile-WorkRecord', 'operations', 'use-case'), { layer: 'uc', group: 'wr' });
  assert.deepEqual(layerOf('SMProfile-WorkRecord', 'operations', 'resource'), { layer: 'rc', group: 'new' });
  const html = layersHtml(NORM_MAP, '');
  const uc = html.slice(html.indexOf('data-layer="uc"'), html.indexOf('</section>', html.indexOf('data-layer="uc"')));
  assert.ok(uc.includes('SMProfile-Customer'), 'Customer: the table says Process, the field says Use Cases');
});

test('N3 normOf', () => {
  assert.equal(normOf({ norm: { standard: 'ISA-88', part: 2 } }), 'isa88');
  assert.equal(normOf({ norm: { standard: 'ISA-95', part: 4 } }), 'p4');
  assert.equal(normOf({}), 'ext');
  assert.match(linksInWordsHtml({ ...NORM_MAP, links: [{ from: 'SMProfile-JobOrder', to: 'SMProfile-Machine', type: 'X', kind: 'contract' }] }, 'SMProfile-JobOrder'), /ISA-95 Part 4/);
});
