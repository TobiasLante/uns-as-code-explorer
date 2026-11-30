// own comparison run 22.11.2026 against UNS-as-Code 0.7.9 (core 6.6.0): HB760 → cnc-12 is recorded on the instance itself
// (aliases: [{ name, measured, on }]); UNS-as-Code resolved it, the Explorer did not — it read only machine-identity.json
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identityOf } from '../src/joins.ts';

const inst = { id: 'cnc-12', code: 'cnc-12', name: 'HB760 (Heidenhain iTNC 530)', aliases: [{ name: 'HB760', measured: 'MEASURED 2026-11-21: ERP resource master', on: '2026-11-21' }], file: 'sites/werk1/instances/cnc-workshop.instance.json' };
const model = { sites: [{ name: 'werk1', files: [], sources: [], instances: [inst] }] };

test('A1 an alias on the instance is a name of the machine, with its evidence date', () => {
  const r = identityOf(model as never, 'werk1', inst as never);
  assert.ok(r.identity.some((n) => n.name === 'HB760' && n.via === 'alias'), JSON.stringify(r));
  assert.equal(r.evidenceOn, '2026-11-21');
  assert.ok(!r.identity.some((n) => n.name === 'HB760 (Heidenhain iTNC 530)'), 'the display name is no alias');
});
