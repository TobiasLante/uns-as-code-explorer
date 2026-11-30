// MCP 0.2.22 rc8 F20 (opt-b3, 21.11.2026): own 8D run against UNSaC 0.7.8 — the work record of an order with 1,515 lots came as one 2.8 MB
// answer; Claude Code saved it to a file and never read it (it fell back to order_context). The record is read the way a person reads a
// file: first its head (counts per type, five keys each), then the type wanted, a page at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordPage } from '../src/tools.ts';

const rec = { workRecordSpecificationID: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' }, counts: { MaterialLot: 7, ProductionOrder: 1 }, views: { signals: {} }, notes: [], next: null, page: { offset: 0, count: 8 },
  entries: [{ informationObjectType: 'ProductionOrder', isa95InformationObjectType: 'Operations Request', object: { id: 'PO-1' }, data: { x: 1 } },
    ...Array.from({ length: 7 }, (_, i) => ({ informationObjectType: 'MaterialLot', isa95InformationObjectType: 'Material Lot', object: { id: `CH-${i}` }, path: [{ rel: 'ACTUAL_MATERIAL' }], data: { n: i } }))] };

test('P1 without a type: the head, counts per type with their ISA-95 type and five keys, no entries', () => {
  const p = recordPage(rec, {});
  assert.equal(p['entries'], undefined);
  assert.equal(p['entriesTotal'], 8);
  assert.deepEqual(p['types'], [{ class: 'ProductionOrder', isa95: 'Operations Request', entries: 1, keys: ['PO-1'] }, { class: 'MaterialLot', isa95: 'Material Lot', entries: 7, keys: ['CH-0', 'CH-1', 'CH-2', 'CH-3', 'CH-4'] }]);
  assert.deepEqual(p['views'], { signals: {} });
  assert.ok(String(p['read']).includes('type'));
});

test('P2 with a type (class or ISA-95 type): its entries with data and path, a page at a time', () => {
  const a = recordPage(rec, { type: 'Material Lot', limit: 5 });
  assert.equal(a['entriesOfType'], 7);
  assert.deepEqual((a['entries'] as { object: { id: string } }[]).map((e) => e.object.id), ['CH-0', 'CH-1', 'CH-2', 'CH-3', 'CH-4']);
  assert.equal(a['nextOffset'], 5);
  const b = recordPage(rec, { type: 'materiallot', offset: 5, limit: 5 });
  assert.deepEqual((b['entries'] as { data: { n: number } }[]).map((e) => e.data.n), [5, 6]);
  assert.equal(b['nextOffset'], null);
});
