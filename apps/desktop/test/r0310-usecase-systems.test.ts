// 0.3.1 (QA review v0.3.0, issues #309 and #311): the export lane's systems came from the entries UNSaC's walk had found — a walk cut by the
// hub left the export lane with no system, no file and an empty notes file; its answer then said "the plant exports contain no records"
// and quoted the empty notes file. The systems of a Use Case come from its specification, never from how far the walk got.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportNotes, useCaseSystems } from '../src/main/export-lane.ts';

const site = {
  name: 'werk1',
  files: [{ path: 'sites/werk1/work-records/8d-order.json', json: { workRecordSpecificationID: '8d-order', informationObjectTypes: [{ type: 'ProductionOrder' }, { type: 'BdeConfirmation' }, { type: 'InspectionLot' }] } }],
  sources: [
    { path: 'a', sourceId: 'erp-production-orders', json: { profileRef: 'SMProfile-ProductionOrder' } },
    { path: 'b', sourceId: 'erp-bde-confirmations', json: { profileRef: 'SMProfile-BdeConfirmation' } },
    { path: 'c', sourceId: 'qms-inspection-lots', json: { profileRef: 'SMProfile-InspectionLot' } },
    { path: 'd', sourceId: 'wms-stock', json: { profileRef: 'SMProfile-StockEntry' } },
  ],
};
const profiles = [
  { profileId: 'SMProfile-ProductionOrder', json: { kgNodeLabel: 'ProductionOrder' } },
  { profileId: 'SMProfile-BdeConfirmation', json: { kgNodeLabel: 'BdeConfirmation' } },
  { profileId: 'SMProfile-InspectionLot', json: { kgNodeLabel: 'InspectionLot' } },
  { profileId: 'SMProfile-StockEntry', json: { kgNodeLabel: 'StockEntry' } },
];

test('the systems of a Use Case come from its specification (the sources whose profile is one of its object types)', () => {
  assert.deepEqual(useCaseSystems(site, profiles, '8d-order'), ['erp-bde-confirmations', 'erp-production-orders', 'qms-inspection-lots']);
});
test('an unknown specification names no system (the caller then keeps what the record found)', () => {
  assert.deepEqual(useCaseSystems(site, profiles, 'nope'), []);
});
test('the notes say per system how it was pulled and how many rows came; a pull with no rows says so', () => {
  const t = exportNotes([{ system: 'erp-production-orders', search: 'the ERP queried by "PO-1"', rows: 1, inRecord: 0 }, { system: 'qms-inspection-lots', search: 'the system\'s export of …', rows: 0, inRecord: 0 }]);
  assert.match(t ?? '', /^erp-production-orders\.csv: the ERP queried by "PO-1" — 1 row$/m);
  assert.match(t ?? '', /^qms-inspection-lots\.csv: .* — 0 rows \(no file\)$/m);
});
test('no system pulled → no notes file at all (an empty notes file was read out in the answers)', () => {
  assert.equal(exportNotes([]), undefined);
});
