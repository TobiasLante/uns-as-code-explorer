// 0.3.0 the class view (approved canvas, board E-flow step 3): per property its type, role and ISA-95 / B2MML path from the class's own
// file; the second tab shows the file as it is (read only, escaped).
//   C1 propDetails reads dataType, valueType, isa95.propertyMap and isa95.notInIsa95 (a list of names)
//   C2 a property named like an Object member ("constructor") finds only its own entry; a file that is no JSON object gives nothing
//   C3 the file tab: path · version · commit, the whole text escaped; no file said plainly
//   C4 the tabs mark the one shown
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propDetails, propDetailHtml, classFileHtml, classTabsHtml } from '../src/renderer/class-view.ts';

const FILE = JSON.stringify({ profileId: 'SMProfile-JobOrder', properties: [
  { name: 'job_order_no', dataType: 'String', valueType: 'ID' },
  { name: 'machine_ref', dataType: 'String' },
  { name: 'workorder_ref', dataType: 'String' },
  { name: 'constructor', dataType: 'Int32' },
], isa95: { propertyMap: { job_order_no: 'JobOrder.ID', machine_ref: 'JobOrder.EquipmentRequirement.EquipmentID' }, notInIsa95: ['workorder_ref'] } }, null, 2);

test('C1 type, role, B2MML path, not in ISA-95', () => {
  const d = propDetails(FILE);
  assert.deepEqual(d.get('job_order_no'), { type: 'String', role: 'ID', b2mml: 'JobOrder.ID' });
  assert.deepEqual(d.get('machine_ref'), { type: 'String', b2mml: 'JobOrder.EquipmentRequirement.EquipmentID' });
  assert.deepEqual(d.get('workorder_ref'), { type: 'String', notInIsa95: true });
  assert.match(propDetailHtml(d.get('job_order_no')), /→ JobOrder\.ID/);
  assert.match(propDetailHtml(d.get('workorder_ref')), /not in ISA-95/);
  assert.equal(propDetailHtml(undefined), '');
});

test('C2 own entries only; no JSON object, nothing', () => {
  assert.deepEqual(propDetails(FILE).get('constructor'), { type: 'Int32' });
  assert.equal(propDetails('not json').size, 0);
  assert.equal(propDetails('[1,2]').size, 0);
});

test('C3 the file tab', () => {
  const html = classFileHtml({ path: 'standard/profiles/operations/job-order.json', text: '{"a":"<b>"}', version: 'current', commit: '85d447890ba7' });
  assert.match(html, /standard\/profiles\/operations\/job-order\.json · current · 85d44789/);
  assert.ok(html.includes('&lt;b&gt;') && !html.includes('<b>'));
  assert.match(classFileHtml(undefined), /no file/);
});

test('C4 the tabs', () => {
  assert.match(classTabsHtml('file'), /data-ctab="file" class="on"/);
  assert.ok(!/data-ctab="class" class="on"/.test(classTabsHtml('file')));
});

// P2 (UNSaC 0.9.0): the head names the model state the UNSaC serves
//   H1 with the git state: branch · commit (8) · date (UTC) · site; H2 an older UNSaC (no git): the site only; H3 escaped; nothing without a model
import { modelStateHtml } from '../src/renderer/class-view.ts';
test('H1-H3 the model state in the head', () => {
  const h = modelStateHtml({ site: 'werk1', git: { commit: '85d447890ba73366e90da16a87cb31fdf0eb48e0', date: '2026-11-24T09:00:00.000Z', branch: 'main' } });
  assert.match(h, /Model: <b>main<\/b> · 85d44789 · 24 Nov 2026 · werk1/);
  assert.match(modelStateHtml({ site: 'werk1' }), /Model: <b>werk1<\/b>$/);
  assert.match(modelStateHtml({ site: 'w<1>', git: { commit: 'a'.repeat(40), date: 'x', branch: null } }), /<b>detached<\/b> · aaaaaaaa · w&lt;1&gt;/);
  assert.equal(modelStateHtml(undefined), '');
});
