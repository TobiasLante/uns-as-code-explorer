// 0.3.0 Process context (recipes) and Use Cases (work records), shaped from the model's own files (approved canvas boards A-process and Main).
//   P1 recipes: article × machine class, version, parked with its reason; only files below sites/<site>/recipes/ with a recipeId
//   P2 bands: band, set point and unit from the parameter, warn/action paired to their band, toleranceSource weighed
//      (drawing / customer_spec / norm = binding, process_estimate = correctable, none or unknown = evidence gap)
//   P3 filter: text over article, machine, setup, name; machine class; parked hidden when asked
//   P4 HTML: model text escaped, parked marked, binding vs estimate vs gap as distinct chips
//   W1 work records: title from the description, anchor and its ISA-95 field, objects with ISA-95 type, via, value references, sources
//   W2 the consumer questions that use a record (a useCases map of the site)
//   W3 HTML: chain from the anchor, table, gaps, escaped
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipeViews, workRecordViews, weightOf } from '../src/main/process-views.ts';
import { filterRecipes, recipeListHtml, recipeDetailHtml, useCasesHtml, workRecordDetailHtml } from '../src/renderer/process-views.ts';
import type { JsonObject } from '@uns-explorer/model-git';

const f = (path: string, json: object) => ({ path, json: json as JsonObject });
const MODEL = {
  profiles: [
    { path: 'standard/profiles/equipment/imm.json', profileId: 'SMProfile-InjectionMoldingMachine', json: { profileId: 'SMProfile-InjectionMoldingMachine', displayName: 'Injection Molding Machine' } as JsonObject, properties: [], constraints: [] },
    { path: 'standard/profiles/operations/production-order.json', profileId: 'SMProfile-ProductionOrder', json: { profileId: 'SMProfile-ProductionOrder', displayName: 'Production Order' } as JsonObject, properties: [], constraints: [] },
    { path: 'standard/profiles/quality/inspection-lot.json', profileId: 'SMProfile-InspectionLot', json: { profileId: 'SMProfile-InspectionLot', kgNodeLabel: 'InspectionLot' } as JsonObject, properties: [], constraints: [] },
  ],
  sites: [{
    name: 'werk1', instances: [],
    sources: [
      { path: 'sites/werk1/sources/rest/po.json', sourceId: 'erp-production-orders', json: { sourceId: 'erp-production-orders', profileRef: 'SMProfile-ProductionOrder' } as JsonObject },
      { path: 'sites/werk1/sources/rest/qms.json', sourceId: 'qms-inspections', json: { sourceId: 'qms-inspections', profileRef: 'SMProfile-InspectionLot' } as JsonObject },
    ],
    files: [
      f('sites/werk1/recipes/recipe-b.json', {
        recipeId: 'RECIPE-B', version: '5.2.0', owner: 'Process Engineering', displayName: 'housing <A> on sgm-004',
        match: { article: 'housing-A', equipmentClass: 'SMProfile-InjectionMoldingMachine', setup: 'mould-A' },
        values: { 'recipe:part_mass_band': [10.01, 10.69], 'recipe:hotrunner_temp_band': [288.5, 301.5], 'recipe:hotrunner_control_limits': { warn: [291.5, 298.5], action: [288.5, 301.5] },
          'recipe:mould_temp_band': [80, 90], 'recipe:cushion_band': [4, 7] },
        toleranceSource: { 'recipe:part_mass_band': 'drawing', 'recipe:hotrunner_temp_band': 'process_estimate', 'recipe:hotrunner_control_limits': 'process_estimate', 'recipe:mould_temp_band': 'norm' },
        parameters: [{ param: 'partMass_g', soll: 10.35, unit: 'GRM', valueFrom: 'recipe:part_mass_band' }, { param: 'hotrunnerTempC', soll: 295, unit: 'CEL', valueFrom: 'recipe:hotrunner_temp_band' }],
        parked: true, parkedAt: '2026-07-12', parkedBy: 'someone', parkedReason: 'never matches <script>an order</script>',
      }),
      f('sites/werk1/recipes/recipe-a.json', {
        recipeId: 'RECIPE-A', version: '1.0.0', displayName: 'sgm-004 default recipe',
        match: { machine: 'sgm-004', equipmentClass: 'SGM-1300' },
        values: { 'recipe:cycle_time_band': [21.6, 26.4] }, toleranceSource: { 'recipe:cycle_time_band': 'customer_spec' }, parameters: [],
      }),
      f('sites/werk1/recipes/recipe-c.json', {
        recipeId: 'RECIPE-C', version: '1.2.0', displayName: '14-1300-001 × IMM',
        match: { article: '_V4_14-1300-001', equipmentClass: 'SMProfile-InjectionMoldingMachine' },
        values: { 'recipe:melt_temp_band': [235, 265] }, toleranceSource: { 'recipe:melt_temp_band': 'process_estimate' }, parameters: [],
      }),
      f('sites/werk1/recipes/no-recipe.json', { something: 'else' }),
      f('sites/werk1/settings/recipe-like.json', { recipeId: 'NOT-A-RECIPE', match: {}, values: {} }),
      f('sites/werk1/work-records/8d-order.json', {
        workRecordSpecificationID: '8d-order', version: '1.6.0', description: '8D for a production order: what ran, <where>.',
        isa95: 'ISA-95 2018 Part 4 Work Record', anchor: 'ProductionOrder', isa95Anchor: { extension: true }, isa95Activity: 'Quality tracking',
        informationObjectTypes: [
          { type: 'ProductionOrder', isa95InformationObjectType: 'Operations Request' },
          { type: 'BdeConfirmation', isa95InformationObjectType: 'Other', isa95OtherValue: 'BdeConfirmation' },
          { type: 'InspectionLot', isa95InformationObjectType: 'Test Result', valueRefs: true },
          { type: 'OperationsEvent', isa95InformationObjectType: 'Operations Event', via: ['InspectionLot'], valueRefs: true },
        ],
        views: { signals: {}, setpoints: {} },
        gaps: [{ between: ['Mould', 'Machine'], reason: 'no network connection yet', waitsFor: 'the mountings' }],
      }),
      f('sites/werk1/work-records/names.json', {
        workRecordSpecificationID: 'names', version: '1.1.0', description: 'The names of a site: every name the model maps.',
        anchor: 'Site', isa95Anchor: { field: 'HierarchyScope' }, informationObjectTypes: [], views: { names: {} },
      }),
      f('sites/werk1/mappings/consumers/cfm.json', { mapId: 'x-use-cases', consumerMapRef: 'consumer-cfm', useCases: { '8d': { workRecordSpecificationRef: '8d-order' }, other: { workRecordSpecificationRef: 'nope' } } }),
    ],
  }],
};

test('P1 recipes of the site: article × class, version, parked', () => {
  const r = recipeViews(MODEL as never, 'werk1');
  assert.deepEqual(r.map((x) => x.recipeId), ['RECIPE-A', 'RECIPE-C', 'RECIPE-B']);
  const b = r.find((x) => x.recipeId === 'RECIPE-B')!;
  assert.equal(b.article, 'housing-A'); assert.equal(b.setup, 'mould-A'); assert.equal(b.version, '5.2.0');
  assert.equal(b.equipmentClassName, 'Injection Molding Machine');
  assert.equal(b.parked, true); assert.match(b.parkedReason!, /never matches/); assert.equal(b.parkedAt, '2026-07-12');
  const a = r.find((x) => x.recipeId === 'RECIPE-A')!;
  assert.equal(a.machine, 'sgm-004'); assert.equal(a.equipmentClass, 'SGM-1300'); assert.equal(a.equipmentClassName, undefined); assert.equal(a.parked, false);
  assert.deepEqual(recipeViews(MODEL as never, 'nowhere'), []);
});

test('P2 bands: set point, unit, limits paired, tolerance source weighed', () => {
  assert.equal(weightOf('drawing'), 'binding'); assert.equal(weightOf('customer_spec'), 'binding'); assert.equal(weightOf('norm'), 'binding');
  assert.equal(weightOf('process_estimate'), 'estimate'); assert.equal(weightOf('unknown'), 'gap'); assert.equal(weightOf('guess'), 'gap');
  const b = recipeViews(MODEL as never, 'werk1').find((x) => x.recipeId === 'RECIPE-B')!;
  assert.equal(b.bands.length, 4, 'the control limits are no band of their own');
  const mass = b.bands.find((x) => x.key === 'recipe:part_mass_band')!;
  assert.deepEqual({ name: mass.name, unit: mass.unit, setpoint: mass.setpoint, band: mass.band, src: mass.toleranceSource, w: mass.weight },
    { name: 'Part mass', unit: 'g', setpoint: '10.35', band: [10.01, 10.69], src: 'drawing', w: 'binding' });
  const hot = b.bands.find((x) => x.key === 'recipe:hotrunner_temp_band')!;
  assert.deepEqual([hot.unit, hot.warn, hot.action, hot.weight], ['°C', [291.5, 298.5], [288.5, 301.5], 'estimate']);
  assert.equal(b.bands.find((x) => x.key === 'recipe:mould_temp_band')!.weight, 'binding');
  const cushion = b.bands.find((x) => x.key === 'recipe:cushion_band')!;
  assert.deepEqual([cushion.toleranceSource, cushion.weight], ['unknown', 'gap']);
  assert.deepEqual(b.counts, { binding: 2, estimate: 1, gap: 1 });
});

test('P3 filter: text, machine class, parked', () => {
  const r = recipeViews(MODEL as never, 'werk1');
  const ids = (x: { recipeId: string }[]) => x.map((y) => y.recipeId);
  assert.deepEqual(ids(filterRecipes(r, { text: 'SGM-004', cls: '', parked: true })), ['RECIPE-A', 'RECIPE-B']);
  assert.deepEqual(ids(filterRecipes(r, { text: 'sgm-004', cls: '', parked: false })), ['RECIPE-A']);
  assert.deepEqual(ids(filterRecipes(r, { text: '', cls: 'SMProfile-InjectionMoldingMachine', parked: true })), ['RECIPE-C', 'RECIPE-B']);
  assert.deepEqual(ids(filterRecipes(r, { text: 'mould-a', cls: 'SGM-1300', parked: true })), []);
  assert.deepEqual(ids(filterRecipes(r, { text: '  ', cls: '', parked: true })), ['RECIPE-A', 'RECIPE-C', 'RECIPE-B']);
});

test('P4 HTML: escaped, parked marked, binding vs estimate vs gap', () => {
  const r = recipeViews(MODEL as never, 'werk1');
  const b = r.find((x) => x.recipeId === 'RECIPE-B')!;
  const list = recipeListHtml(r, { text: '', cls: '', parked: true }, b.file);
  assert.match(list, /3 of 3 recipes/);
  assert.match(list, /data-recipe="sites\/werk1\/recipes\/recipe-b\.json" class="sel"/);
  assert.match(list, /pv-status parked">parked/); assert.match(list, /pv-status active">active/);
  const d = recipeDetailHtml(b);
  assert.ok(d.includes('housing &lt;A&gt; on sgm-004') && !d.includes('<A>'));
  assert.ok(d.includes('&lt;script&gt;') && !d.includes('<script>'));
  assert.match(d, /Parked<\/b> since 2026-07-12/);
  assert.match(d, /pv-tol binding[^>]*>drawing · binding/);
  assert.match(d, /pv-tol binding[^>]*>norm · binding/);
  assert.match(d, /pv-tol estimate[^>]*>process estimate · correctable/);
  assert.match(d, /pv-tol gap[^>]*>unknown · evidence gap/);
  assert.match(d, /<i>warn<\/i> 291\.5 – 298\.5<\/span><span class="pv-lim"><i>action<\/i> 288\.5 – 301\.5/);
  assert.match(d, /pv-tol gap">1 evidence gap</);
  assert.match(recipeDetailHtml(r.find((x) => x.recipeId === 'RECIPE-A')), /pv-tol none">0 evidence gaps</);
  // binding bands come first
  assert.ok(d.indexOf('Part mass') < d.indexOf('Hotrunner temp'));
  assert.match(recipeListHtml([], { text: '', cls: '', parked: true }, ''), /no recipes/);
  assert.match(recipeDetailHtml(undefined), /Pick a recipe/);
});

test('W1 work records: title, anchor, objects, via, value references, sources', () => {
  const w = workRecordViews(MODEL as never, 'werk1');
  assert.deepEqual(w.map((x) => x.id), ['8d-order', 'names']);
  const d = w[0]!;
  assert.equal(d.title, '8D for a production order'); assert.equal(d.summary, 'What ran, <where>.');
  assert.equal(d.anchor, 'ProductionOrder'); assert.equal(d.anchorIsa95, 'an extension (no ISA-95 object)'); assert.deepEqual(d.anchorSources, ['erp-production-orders']);
  assert.equal(d.activity, 'Quality tracking');
  const po = d.objects[0]!;
  assert.deepEqual([po.isAnchor, po.isa95, po.domain, po.profileName], [true, 'Operations Request', 'operations', 'Production Order']);
  assert.equal(d.objects[1]!.isa95, 'Other: BdeConfirmation'); assert.deepEqual(d.objects[1]!.sources, []);
  const lot = d.objects[2]!;
  assert.deepEqual([lot.valueRefs, lot.via, lot.sources, lot.domain], [true, [], ['qms-inspections'], 'quality']);
  assert.deepEqual(d.objects[3]!.via, ['InspectionLot']);
  assert.deepEqual(d.views, ['signals', 'setpoints']);
  assert.equal(d.gaps[0]!.waitsFor, 'the mountings');
  assert.equal(w[1]!.anchorIsa95, 'ISA-95 field HierarchyScope'); assert.deepEqual(w[1]!.objects, []);
});

test('W2 the consumer questions that use a record', () => {
  const w = workRecordViews(MODEL as never, 'werk1');
  assert.deepEqual(w[0]!.usedBy, [{ consumer: 'consumer-cfm', question: '8d', file: 'sites/werk1/mappings/consumers/cfm.json' }]);
  assert.deepEqual(w[1]!.usedBy, []);
});

test('W3 HTML: list, chain from the anchor, table, gaps, escaped', () => {
  const w = workRecordViews(MODEL as never, 'werk1');
  const html = useCasesHtml(w, '8d-order');
  assert.match(html, /Work Records · 2/); assert.match(html, /Consumers · 1/);
  assert.match(html, /data-wr="8d-order"[^>]*>|class="pv-wr sel" data-wr="8d-order"/);
  assert.ok(html.includes('What ran, &lt;where&gt;.') && !html.includes('<where>'));
  const d = workRecordDetailHtml(w[0]);
  assert.match(d, /used by consumer-cfm · question “8d”/);
  assert.match(d, /pv-cls dom-operations anchor">ProductionOrder/);
  assert.match(d, /↳ via<\/span><span class="pv-via">InspectionLot<\/span>/);
  assert.match(d, /from the anchor, by value reference/);
  assert.match(d, /via InspectionLot, by value reference/);
  assert.match(d, /Gap between Mould and Machine/);
  assert.match(workRecordDetailHtml(w[1]), /lists no information object besides the anchor/);
  assert.match(workRecordDetailHtml(w[1]), /<td>ISA-95 field HierarchyScope<\/td><td>the anchor<\/td>/);
});
