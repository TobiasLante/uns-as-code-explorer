// MCP 0.2.22 rc8 F28 (opt-b3, 21.11.2026): own comparison runs against UNSaC 0.7.8 — plan_check said "sgm-006 ∉ POOL-SGM" although werk1
// 0.7.8 (next 639c4d0) declares sgm-006 equipmentClass SGM-1300 and model-equipment-classes gives SGM-1300 the parent POOL-SGM (opt-81).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { machineClassesOf } from '../src/tools.ts';

const site = {
  instances: [{ id: 'sgm-workshop', code: 'sgm-workshop', partOf: 'werk1' }, { id: 'werk1', code: 'werk1' }],
  files: [{ json: { sourceId: 'model-equipment-classes', records: [{ equipment_class_id: 'POOL-SGM', name: 'sgm pool' }, { equipment_class_id: 'SGM-1300', parent: 'POOL-SGM' }] } }],
};

test('M1 the machine\'s equipmentClass and every parent class of it; the places above it', () => {
  const c = machineClassesOf({ id: 'sgm-006', equipmentClass: 'SGM-1300', partOf: 'sgm-workshop' }, site);
  assert.deepEqual(c.sort(), ['POOL-SGM', 'SGM-1300', 'sgm-workshop', 'werk1']);
});

test('M2 the pool directly (cnc-002 equipmentClass POOL-CNC); no class declared: only the places', () => {
  assert.ok(machineClassesOf({ id: 'cnc-002', equipmentClass: 'POOL-CNC' }, site).includes('POOL-CNC'));
  assert.deepEqual(machineClassesOf({ id: 'x', partOf: 'werk1' }, site), ['werk1']);
});
