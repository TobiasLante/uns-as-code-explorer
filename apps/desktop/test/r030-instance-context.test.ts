// r030-instance-context.test.ts — oracle of the 0.3.0 instance view (board F-entity): below the existing cards of an instance, three
// cards from the model files — its machine limits (settings over the class defaults), the recipes that can bind to it, the work records
// that touch it — and in the property table readable units and only the end of a topic. The fixture copies the shape of the real
// osf-schemas files (sites/werk1/settings, recipes, work-records; standard/profiles/equipment/injection-molding-machine.json).
//   L  limits: own band from the settings file, class default from the profile constraint, unit and severity, settings version/owner
//   R  recipes: bind by match.equipmentClass (profile or equipment class), match.machine narrows; another machine does not fit; parked shown parked
//   W  work records: anchor Machine, a chain through a contract edge to Machine (IN_SCOPE_OF does not count), names; others left out
//   U  units: CEL → °C, P1 → %, MIN → min, C62 → pcs; an unknown code stays
//   T  topic: the end only, the full topic in the title
//   E  every model text escaped
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instanceContext } from '../src/main/instance-context.ts';
import { readableUnit, topicEnd, topicLabels, limitsHtml, recipesHtml, workRecordsHtml, instanceContextHtml } from '../src/renderer/instance-context.ts';
import { entityHtml } from '../src/renderer/model-explorer.ts';

const machine = { path: 'standard/profiles/equipment/machine.json', profileId: 'SMProfile-Machine', json: { profileId: 'SMProfile-Machine', kgNodeLabel: 'Machine', parentType: null }, properties: [], constraints: [] };
const imm = {
  path: 'standard/profiles/equipment/injection-molding-machine.json', profileId: 'SMProfile-InjectionMoldingMachine',
  json: { profileId: 'SMProfile-InjectionMoldingMachine', displayName: 'Injection Molding Machine', kgNodeLabel: 'InjectionMoldingMachine', parentType: 'Machine',
    settings: [{ ref: 'capability:hotrunner_temp', shape: 'band' }, { ref: 'capability:peak_pressure', shape: 'band' }] },
  properties: [{ name: 'Act_Temp_Hotrunner', unit: 'CEL' }, { name: 'Act_Pressure_Peak', unit: 'BAR' }],
  constraints: [
    { name: 'equipment_hotrunner_temp_envelope', severity: 'warning', require: { attr: 'Act_Temp_Hotrunner', op: 'between', valueFrom: 'capability:hotrunner_temp', default: [180, 310] } },
    { name: 'equipment_peak_pressure_limit', severity: 'error', require: { attr: 'Act_Pressure_Peak', op: 'between', valueFrom: 'capability:peak_pressure', default: [0, 2200] } },
  ],
};
const contract = { path: 'standard/contract.json', json: {
  nodes: { Machine: { profile: 'SMProfile-Machine' }, InjectionMoldingMachine: { profile: 'SMProfile-InjectionMoldingMachine', parentType: 'Machine' } },
  edges: [
    { type: 'ACTUAL_EQUIPMENT', from: 'SegmentResponse', to: ['EquipmentClass', 'Machine'] },
    { type: 'IN_SCOPE_OF', from: 'WorkSchedule', to: ['Machine', 'Site'] },
    { type: 'PART_OF', from: 'Area', to: ['Site'] },
  ] } };
const file = (path: string, json: object) => ({ path: `sites/werk1/${path}`, json });
const recipe = (id: string, match: object, extra: object = {}) => file(`recipes/${id}.json`, { recipeId: id, version: '1.0.0', match, ...extra });
const files = [
  file('settings/sgm-004.settings.json', { settingsId: 'SETTINGS-sgm-004', instanceRef: 'sgm-004', equipment_class_ref: 'SGM-1300', version: '2.0.0', owner: 'Maintenance',
    values: { 'capability:peak_pressure': [0, 1800] }, toleranceSource: { 'capability:peak_pressure': 'norm' } }),
  file('settings/sgm-005.settings.json', { instanceRef: 'sgm-005', version: '2.0.0', values: { 'capability:peak_pressure': [0, 900] } }),
  recipe('RECIPE-sgm-004-default', { machine: 'sgm-004', equipmentClass: 'SGM-1300' }, { displayName: 'sgm-004 default recipe' }),
  recipe('RECIPE-sgm-005-default', { machine: 'sgm-005', equipmentClass: 'SGM-1300' }),
  recipe('RECIPE-housing-A', { article: 'housing-A', equipmentClass: 'SMProfile-InjectionMoldingMachine', setup: 'mould-A' }, { parked: true, parkedReason: 'can NEVER match <any> order' }),
  recipe('RECIPE-v4-001', { article: '_V4_12-0044-001', equipmentClass: 'SMProfile-InjectionMoldingMachine' }),
  recipe('RECIPE-cnc', { article: 'shaft', equipmentClass: 'SMProfile-CncMachine' }),
  file('work-records/breakdown.json', { workRecordSpecificationID: 'breakdown', version: '1.3.0', anchor: 'Machine', description: 'A machine in a time window.' }),
  file('work-records/8d-order.json', { workRecordSpecificationID: '8d-order', version: '1.6.0', anchor: 'ProductionOrder', informationObjectTypes: [{ type: 'ProductionOrder' }, { type: 'SegmentResponse' }] }),
  file('work-records/lot-trace.json', { workRecordSpecificationID: 'lot-trace', anchor: 'MaterialLot', informationObjectTypes: [{ type: 'ProductionOrder', via: ['SegmentResponse'] }] }),
  file('work-records/names.json', { workRecordSpecificationID: 'names', anchor: 'Site', informationObjectTypes: [], views: { names: {} } }),
  file('work-records/morning.json', { workRecordSpecificationID: 'morning', anchor: 'Site', informationObjectTypes: [{ type: 'WorkSchedule' }], views: { window: {} } }),
];
const model = {
  tag: { name: 'next', commit: 'abc' }, contract, profiles: [machine, imm], payloads: [], problems: [],
  sites: [{ name: 'werk1', sources: [], files,
    instances: [{ id: 'sgm-004', code: 'sgm-004', class: 'SMProfile-InjectionMoldingMachine', equipmentClass: 'SGM-1300', partOf: 'sgm-line-a', file: 'x' }] }],
} as never;
const ctx = instanceContext(model, 'werk1', 'sgm-004')!;

test('L the limits: own band from the settings file over the class default, with unit, severity, tolerance source, version and owner', () => {
  assert.deepEqual(ctx.settings, { file: 'sites/werk1/settings/sgm-004.settings.json', version: '2.0.0', owner: 'Maintenance' });
  const hot = ctx.limits.find((r) => r.ref === 'capability:hotrunner_temp')!, peak = ctx.limits.find((r) => r.ref === 'capability:peak_pressure')!;
  assert.deepEqual(hot, { ref: 'capability:hotrunner_temp', attr: 'Act_Temp_Hotrunner', unit: 'CEL', band: [180, 310], from: 'class', severity: 'warning' });
  assert.deepEqual(peak, { ref: 'capability:peak_pressure', attr: 'Act_Pressure_Peak', unit: 'BAR', band: [0, 1800], from: 'own', severity: 'error', toleranceSource: 'norm' });
  const html = limitsHtml(ctx);
  assert.match(html, /settings 2\.0\.0 · owner Maintenance/);
  assert.match(html, /180 – 310<\/td><td class="nw">°C</);
  assert.match(html, /0 – 1800<\/td><td class="nw">bar</);
  assert.match(html, /1 own limit /);
  assert.match(html, /<th>tolerance source<\/th>/);
});

test('L an instance without own values: the class defaults apply', () => {
  const m = structuredClone(model) as { sites: { files: { path: string; json: { values?: object } }[] }[] };
  m.sites[0]!.files[0]!.json.values = {};
  const c = instanceContext(m as never, 'werk1', 'sgm-004')!;
  assert.ok(c.limits.every((r) => r.from === 'class'));
  assert.match(limitsHtml(c), /No own limits: the class defaults of Injection Molding Machine apply\./);
  assert.ok(!limitsHtml(c).includes('tolerance source'), 'a class default carries no tolerance source of the settings file');
});

test('R recipes bind by match.equipmentClass; match.machine narrows; another machine or class does not fit; parked stays parked', () => {
  assert.deepEqual(ctx.recipes.map((r) => [r.recipeId, r.scope, r.parked]), [
    ['RECIPE-sgm-004-default', 'machine', false], ['RECIPE-housing-A', 'class', true], ['RECIPE-v4-001', 'class', false]]);
  assert.equal(ctx.otherRecipes, 2);
  const html = recipesHtml(ctx);
  assert.match(html, /3 by match\.equipmentClass · 1 parked · 2 more in the site fit other machines/);
  assert.match(html, /<tr class="ic-parked">.*RECIPE-housing-A.*mould-A.*<span class="rel-only" title="can NEVER match &lt;any&gt; order">parked<\/span>/);
  assert.match(html, /RECIPE-sgm-004-default.*this machine.*active/);
  assert.ok(!html.includes('RECIPE-sgm-005-default') && !html.includes('RECIPE-cnc'));
});

test('W work records: anchored on Machine, reached through a contract edge, the names; IN_SCOPE_OF alone does not touch', () => {
  assert.deepEqual(ctx.workRecords.map((w) => [w.id, w.how, w.via]), [
    ['breakdown', 'anchor', undefined], ['8d-order', 'chain', ['SegmentResponse ACTUAL_EQUIPMENT']], ['lot-trace', 'chain', ['SegmentResponse ACTUAL_EQUIPMENT']], ['names', 'names', undefined]]);
  const html = workRecordsHtml(ctx);
  assert.match(html, /breakdown<\/b> <span class="lvl">1\.3\.0<\/span> · anchored on this machine/);
  assert.match(html, /reaches it through <span class="reltag">SegmentResponse ACTUAL_EQUIPMENT<\/span>/);
  assert.ok(!html.includes('morning'));
});

test('U readable units for the codes the model uses; an unknown code stays', () => {
  assert.deepEqual(['CEL', 'P1', 'MIN', 'C62', 'BAR', 'L2', 'C16', 'XYZ', undefined].map(readableUnit), ['°C', '%', 'min', 'pcs', 'bar', 'l/min', 'mm/s', 'XYZ', '']);
  assert.equal(readableUnit('constructor'), 'constructor');
});

test('T the topic column shows the end of the topic, the whole topic in the title', () => {
  const t = 'factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.Act_Temp_Hotrunner#0';
  assert.equal(topicEnd(t), '…\u2060telemetry.Act_Temp_Hotrunner#0');
  assert.equal(topicEnd('a/b/c'), '…\u2060b/c');
  assert.equal(topicEnd('short.one'), 'short.one');
  const e = { id: 'sgm-004', path: ['sgm-004'], children: [], sources: [], attributes: [{ name: 'Act_Temp_Hotrunner', role: 'PV', unit: 'CEL', delivery: 'telemetry', value: '311.3', at: 1, topics: [t] }] };
  const html = entityHtml(e as never, '', undefined, []);
  assert.ok(html.includes(`title="${t}">…\u2060telemetry.Act_Temp_Hotrunner#0</a>`), html);
  assert.ok(html.includes('<td>°C</td>'));
  assert.ok(html.includes('<h2>Properties') && html.includes('<h2>Data sources</h2>') && html.includes('Related objects'), 'the existing cards stay');
});

test('E every model text is escaped', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const c = { id: 'x', classId: evil, className: evil, settings: { file: evil, version: evil, owner: evil },
    limits: [{ ref: evil, attr: evil, unit: evil, band: [1, 2], from: 'class', severity: evil, toleranceSource: evil }],
    recipes: [{ recipeId: evil, name: evil, article: evil, setup: evil, version: evil, file: evil, scope: 'class', parked: true, parkedReason: evil }],
    otherRecipes: 0, workRecords: [{ id: evil, version: evil, description: evil, file: evil, how: 'chain', via: [evil] }] } as never;
  const html = instanceContextHtml(c);
  assert.ok(!html.includes('<img'), html);
  assert.ok(html.includes('&lt;img'));
  assert.equal(instanceContextHtml(undefined), '');
});

test('A a line or an area (no settings, no limits, no recipes, no work record) gets none of the three cards', () => {
  const area = { id: 'sgm', limits: [], recipes: [], otherRecipes: 5, workRecords: [] } as never;
  assert.equal(instanceContextHtml(area), '');
  const html = instanceContextHtml(ctx);
  assert.ok(html.includes('id="ic-limits"') && html.includes('id="ic-recipes"') && html.includes('id="ic-records"'));
});

test('T2 the cavities of one signal (#0, #1, #2) after the first topic show their index only, each a link of its own', () => {
  const b = 'factory.werk1.sgm.line-a.sgm-004.InjectionMoldingMachine.telemetry.Act_Pressure_Cavity';
  assert.deepEqual(topicLabels([`${b}#0`, `${b}#1`, `${b}#2`]), ['…\u2060telemetry.Act_Pressure_Cavity#0', '#1', '#2']);
  assert.deepEqual(topicLabels(['a.b.c.x', 'a.b.c.y']), ['…\u2060c.x', '…\u2060c.y']);
  const e = { id: 'sgm-004', path: ['sgm-004'], children: [], sources: [], attributes: [{ name: 'Act_Pressure_Cavity', role: 'PV', unit: 'BAR', topics: [`${b}#0`, `${b}#1`] }] };
  const html = entityHtml(e as never, '', undefined, []);
  assert.ok(html.includes(`data-t="${b}#1" class="" title="${b}#1">#1</a>`), html);
});
