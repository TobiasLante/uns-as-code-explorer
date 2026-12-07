// 0.3.1 (QA review on fix/030-031-review 2a2a457, 8D of a running order): the work record held 1,446 confirmations (good 20,124), the export
// side's file 1,426 (good 19,847) — the record came from UNS-as-Code after the snapshot both exports were made from, and 20 confirmations had
// come in between. The plant side had the record's records, the export side not: both answers missed the core fact. The export side pulls
// what a person gets from the system at that moment; the record's records are such records. Written BEFORE the code; never edit it to make
// it pass.
//   E1 exportPool: the record's records first (their sourceId, id, data), then the period's, then the snapshot's — the newest version first
//   E2 a confirmation only the record holds reaches the export side's file of its system when it names the key; one that does not, not
//   E3 entries without a system record (no sourceId, id or data object) are not taken
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportPool, userExports } from '../src/main/export-lane.ts';

const rec = (id: string, good: number) => ({ sourceId: 'erp-bde-confirmations', id, data: { confirmation_no: id, production_order_no: 'PO-1', good_qty: good } });

test('E1 E3 the record first, then the period, then the snapshot', () => {
  const entries = [
    { informationObjectType: 'OperationsPerformance', object: { class: 'BdeConfirmation', sourceId: 'erp-bde-confirmations', id: 'B-3' }, data: rec('B-3', 9).data },
    { informationObjectType: 'ProductionOrder', object: { class: 'ProductionOrder', id: 'PO-1' }, data: { production_order_no: 'PO-1' } },
    { informationObjectType: 'MaterialLot', object: { sourceId: 'erp-material-lots', id: 'L-1' } },
  ];
  const got = [...exportPool(entries, [rec('B-2', 5)], [rec('B-1', 1), rec('B-3', 7)])];
  assert.deepEqual(got.map((r) => r.id), ['B-3', 'B-2', 'B-1', 'B-3']);
  assert.deepEqual(got[0], rec('B-3', 9));
});

test('E2 a confirmation only the record holds is in the export when it names the key', () => {
  const entries = [{ object: { sourceId: 'erp-bde-confirmations', id: 'B-9' }, data: rec('B-9', 4).data }, { object: { sourceId: 'erp-bde-confirmations', id: 'B-X' }, data: { confirmation_no: 'B-X', production_order_no: 'PO-2', good_qty: 1 } }];
  const ux = userExports(['erp-bde-confirmations'], ['PO-1'], Date.now(), exportPool(entries, [], [rec('B-1', 1)]));
  const f = ux.files.find((x) => x.name.startsWith('erp-bde-confirmations'))!;
  assert.ok(f !== undefined, 'the system is exported');
  assert.equal(f.rows, 2, f.text);
  assert.match(f.text, /B-9/);
  assert.doesNotMatch(f.text, /B-X/);
});
