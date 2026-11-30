// 0.3.0 views C/E (approved canvas boards C-map, E-flow): a question = a work record specification of the site; its classes as a path.
//   Q1 questionPaths reads the specs below sites/<site>/work-records/ (id, title, anchor, steps with via/by value, views, gaps), sorted; other files left out
//   Q2 the path: anchor, then each type, then the machine (signals/set points) and the article (set points); unknown types left out; no duplicates
//   Q3 the bands: classes on the path are "path", the rest "far", and a group says "n of m on the path"; a picked class takes over
//   Q4 the story: anchor first, each class a link, how it is reached, escaped; the step bar marks where a person is
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelMap, MapCard } from '@uns-explorer/ontology';
import { questionPaths } from '../src/main/question-paths.ts';
import { questionPathIds, questionStoryHtml, stepBarHtml, questionPickHtml } from '../src/renderer/question.ts';
import { layersHtml } from '../src/renderer/layers.ts';

const file = (path: string, json: unknown) => ({ path, json, text: JSON.stringify(json) });
const MODEL = { sites: [{ name: 'werk1', instances: [], sources: [], files: [
  file('sites/werk1/work-records/8d-order.json', { workRecordSpecificationID: '8d-order', description: '8D for a production order: what ran <where>.', anchor: 'ProductionOrder',
    informationObjectTypes: [{ type: 'ProductionOrder', isa95InformationObjectType: 'Operations Request' }, { type: 'MaterialLot', isa95InformationObjectType: 'Material Lot', via: ['SegmentResponse'] },
      { type: 'InspectionLot', valueRefs: true }, { type: 'Nowhere' }], views: { signals: {}, setpoints: {} }, gaps: [{}] }),
  file('sites/werk1/work-records/morning.json', { workRecordSpecificationID: 'morning', description: 'Morning report for a site: yesterday.', anchor: 'Site', views: { window: {} } }),
  file('sites/werk1/recipes/x.json', { recipeId: 'x' }),
  file('sites/werk2/work-records/other.json', { workRecordSpecificationID: 'other', anchor: 'Site' }),
] }] } as never;
const card = (profileId: string, name: string): MapCard => ({ profileId, name, attributes: 1, abstract: false });
const MAP: ModelMap = { domains: [
  { domain: 'operations', columns: [{ name: 'o', cards: [card('SMProfile-ProductionOrder', 'Production Order (order)'), card('SMProfile-SegmentResponse', 'Segment Response')] }] },
  { domain: 'material', columns: [{ name: 'm', cards: [card('SMProfile-MaterialLot', 'Material Lot'), card('SMProfile-Article', 'Article')] }] },
  { domain: 'quality', columns: [{ name: 'q', cards: [card('SMProfile-InspectionLot', 'Inspection Lot')] }] },
  { domain: 'equipment', columns: [{ name: 'e', cards: [card('SMProfile-Machine', 'Machine'), card('SMProfile-Site', 'Site')] }] },
], links: [], counts: { profiles: 7, properties: 7, withoutProperties: 0, relationships: 0, entities: 0 } };

test('Q1 the questions of the site', () => {
  const qs = questionPaths(MODEL, 'werk1');
  assert.deepEqual(qs.map((q) => q.id), ['8d-order', 'morning']);
  assert.equal(qs[0]!.title, '8D for a production order');
  assert.deepEqual(qs[0]!.steps[1], { type: 'MaterialLot', io: 'Material Lot', via: ['SegmentResponse'], byValue: false });
  assert.equal(qs[0]!.steps[2]!.byValue, true);
  assert.deepEqual(qs[0]!.views, ['signals', 'setpoints']);
  assert.equal(qs[0]!.gaps, 1);
});

test('Q2 the path', () => {
  const [q8, qm] = questionPaths(MODEL, 'werk1');
  assert.deepEqual(questionPathIds(MAP, q8!), ['SMProfile-ProductionOrder', 'SMProfile-MaterialLot', 'SMProfile-InspectionLot', 'SMProfile-Machine', 'SMProfile-Article']);
  assert.deepEqual(questionPathIds(MAP, qm!), ['SMProfile-Site']);
});

test('Q3 the bands light the path; a pick takes over', () => {
  const [q8] = questionPaths(MODEL, 'werk1');
  const html = layersHtml(MAP, '', 'layers', questionPathIds(MAP, q8!));
  const cls = (id: string) => new RegExp(`class="lx-chip ([a-z]+)"[^>]*data-p="${id}"`).exec(html)?.[1];
  assert.equal(cls('SMProfile-MaterialLot'), 'path');
  assert.equal(cls('SMProfile-SegmentResponse'), 'far');
  assert.match(html, /on the path/);
  const picked = layersHtml(MAP, 'SMProfile-Site', 'layers', questionPathIds(MAP, q8!));
  assert.ok(!/lx-chip path/.test(picked));
});

test('Q4 the story and the step bar', () => {
  const [q8] = questionPaths(MODEL, 'werk1');
  const s = questionStoryHtml(MAP, q8!);
  assert.ok(s.indexOf('data-p="SMProfile-ProductionOrder"') < s.indexOf('data-p="SMProfile-MaterialLot"'), 'anchor first');
  assert.match(s, /reached through <a href="#" data-p="SMProfile-SegmentResponse">Segment Response<\/a>/);
  assert.match(s, /found by the value the record names/);
  assert.ok(s.includes('&lt;where&gt;') && !s.includes('<where>'));
  assert.match(s, /1 gap/);
  assert.match(stepBarHtml('8d-order', ''), /q-step on"><b>1/);
  assert.match(stepBarHtml('', ''), /q-step on"><b>2/);
  assert.match(stepBarHtml('8d-order', 'SMProfile-Site'), /q-step on"><b>3/);
  assert.match(questionPickHtml(questionPaths(MODEL, 'werk1'), 'morning'), /value="morning" selected/);
});
