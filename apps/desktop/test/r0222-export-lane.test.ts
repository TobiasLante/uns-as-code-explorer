// 0.2.22 rc8 (owner 21.11.2026: „claude for manufacturing ursprung gegen unser konzept … nicht stillschweigend“): the left lane's exports
// as a person pulls them, and the claim check — the same rule for both answers
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseWindow, claimCheck, userExports, userKeys, userKeysAsync } from '../src/main/export-lane.ts';

const rec = {
  anchor: { type: 'ProductionOrder', id: 'PO-100' },
  entries: [
    { informationObjectType: 'BdeConfirmation', isa95InformationObjectType: 'Other', object: { id: 'RK-1', sourceId: 'mes-bde' }, data: { confirmation_no: 'RK-1', production_order_no: 'PO-100', machine_ref: 'sgm-04', actual_end_time: '2026-11-20T08:00:00Z' } },
    { informationObjectType: 'BdeConfirmation', isa95InformationObjectType: 'Other', object: { id: 'RK-2', sourceId: 'mes-bde' }, data: { confirmation_no: 'RK-2', production_order_no: 'PO-100', machine_ref: 'sgm-04', actual_end_time: '2026-11-20T10:00:00Z' } },
    // tied through the confirmation only — a search for the order number does not find it
    { informationObjectType: 'InspectionLot', isa95InformationObjectType: 'Test Result', object: { id: 'QMLOT-7', sourceId: 'qms' }, data: { lot_no: 'QMLOT-7', confirmation_no: 'RK-1' } },
    { informationObjectType: 'MaterialLot', isa95InformationObjectType: 'Material Lot', object: { id: 'CH-sgm-04-001', sourceId: 'erp-lots' }, data: { material_lot_no: 'CH-sgm-04-001', job_order_ref: 'PO-100.10' } },
  ],
};

// PIN MOVED E1/E2/E4/E6/E8 (opt-b3 24.11.2026; owner: „wir müssen aber export nicht künstlich gut machen und ihr alles vorkaufen. schau
// mal im claude for manufacturing repo“ → „ja, bau es so um“): the left side reads as Claude for Manufacturing does (anthropics/
// claude-plugins-official: shared/erp-connectors.md, data-consolidate) — the ERP by its connector, queried by the number in hand; the
// shop-floor systems (MES, QMS, WMS) as the period's file export. No second search round by us, nothing from the work record.
const pool0 = [
  { sourceId: 'erp-bde', id: 'RK-1', data: { confirmation_no: 'RK-1', production_order_no: 'PO-100', machine_ref: 'sgm-04', actual_end_time: '2026-11-20T08:00:00Z' } },
  { sourceId: 'erp-bde', id: 'RK-2', data: { confirmation_no: 'RK-2', production_order_no: 'PO-100', machine_ref: 'sgm-04', actual_end_time: '2026-11-20T10:00:00Z' } },
  { sourceId: 'erp-bde', id: 'RK-X', data: { confirmation_no: 'RK-X', production_order_no: 'PO-200', machine_ref: 'sgm-09', actual_end_time: '2026-11-20T09:00:00Z' } },
  // the QMS names only the confirmation: the ERP query by order does not find it, the QMS export of the period holds it (with others)
  { sourceId: 'qms', id: 'QMLOT-7', data: { lot_no: 'QMLOT-7', confirmation_no: 'RK-1', created_at: '2026-11-20T08:05:00Z' } },
  { sourceId: 'qms', id: 'QMLOT-8', data: { lot_no: 'QMLOT-8', confirmation_no: 'RK-X', created_at: '2026-11-20T09:05:00Z' } },
  { sourceId: 'qms', id: 'QMLOT-OLD', data: { lot_no: 'QMLOT-OLD', created_at: '2026-11-10T09:05:00Z' } },
];
const NOW = Date.parse('2026-11-21T12:00:00Z');

test('E1 the ERP queried by the key, the shop-floor systems exported for the case\'s period — the recipe says which', () => {
  const win = caseWindow(pool0, ['PO-100'], NOW);
  assert.deepEqual(win, { from: Date.parse('2026-11-19T08:00:00Z'), to: Date.parse('2026-11-21T10:00:00Z') });
  const u = userExports(['erp-bde', 'qms'], ['PO-100'], NOW, pool0, win);
  assert.deepEqual(u.files.map((f) => [f.name, f.rows]), [['erp-bde.csv', 2], ['qms.csv', 2]], 'ERP: only PO-100; QMS: the period, both lots, not the old one');
  assert.match(u.recipe.find((r) => r.system === 'erp-bde')!.search, /ERP queried by "PO-100"/);
  assert.match(u.recipe.find((r) => r.system === 'qms')!.search, /export of 2026-11-19T08:00Z … 2026-11-21T10:00Z/);
  assert.deepEqual(u.machines, ['sgm-04'], 'the raw machine name of the case\'s rows');
  assert.ok(!/element_id/.test(u.files.map((f) => f.text).join('')), 'no model column');
});

test('E2 a machine: also the names the systems\' own rows give it (sgm-04 for sgm-004); a system the Use Case does not read is not exported', () => {
  assert.deepEqual(userKeys(pool0, 'Machine', 'sgm-004').sort(), ['sgm-004', 'sgm-04']);
  const u = userExports(['erp-bde'], ['PO-100'], NOW, pool0, caseWindow(pool0, ['PO-100'], NOW));
  assert.deepEqual(u.files.map((f) => f.name), ['erp-bde.csv']);
});

test('E3 the claim check: proven, not tied, unknown, not named — the same rule for any text', async () => {
  const hub = new Set(['RK-9']);
  const c = await claimCheck('Lots CH-sgm-04-001 and QMLOT-7 came from RK-1; RK-9 also ran; QMLOT-99 failed.', rec, async (id) => hub.has(id));
  assert.deepEqual(c.proven, ['CH-sgm-04-001', 'QMLOT-7', 'RK-1']);
  assert.deepEqual(c.unrelated, ['RK-9']);
  assert.deepEqual(c.unknown, ['QMLOT-99']);
  assert.deepEqual(c.missed['Other'], { missed: 1, of: 2 });
});

// own 8D run 21.11.2026 against UNSaC 0.7.8: the order's due date set the historian window four days past the run (every count 0), the
// machine_type 'sgm' became a machine, and "CH-sgm-06-…" (a range written short) counted as an unknown ID
test('E4 the historian window is the time things happened — no plan or due date, nothing in the future; a machine type is no machine', () => {
  const pool = [
    { sourceId: 'erp-po', id: 'PO-1', data: { order_no: 'PO-1', due_date: '2026-11-25T00:00:00Z', planned_start: '2026-11-19T00:00:00Z', machine_type: 'sgm' } },
    { sourceId: 'erp-bde', id: 'RK-1', data: { order_no: 'PO-1', machine_ref: 'sgm-06', actual_start_time: '2026-11-21T00:49:00Z', actual_end_time: '2026-11-21T05:01:00Z', posted_at: '2026-11-30T00:00:00Z' } },
  ];
  const u = userExports(['erp-po', 'erp-bde'], ['PO-1'], Date.parse('2026-11-21T12:00:00Z'), pool);
  assert.deepEqual(u.window, { from: Date.parse('2026-11-21T00:49:00Z'), to: Date.parse('2026-11-21T05:01:00Z') });
  assert.deepEqual(u.machines, ['sgm-06']);
});

test('E5 an ID written short for a range is no claim; a made-up full ID still is', async () => {
  const c = await claimCheck('Lots CH-sgm-04-… to CH-sgm-04-001; also CH-sgm-04-777.', rec, async () => false);
  assert.deepEqual(c.unknown, ['CH-sgm-04-777']);
  assert.deepEqual(c.proven, ['CH-sgm-04-001']);
});

test('E6 no second search round by us: a row the key does not find in the ERP stays out; the reference is Claude\'s to follow', () => {
  const pool = [
    { sourceId: 'erp-lots', id: 'CH-9', data: { material_lot_no: 'CH-9', workorder_ref: 'PO-777', created_at: '2026-11-20T08:00:00Z' } },
    { sourceId: 'erp-bde', id: 'RK-7a', data: { confirmation_no: 'RK-7a', production_order_no: 'PO-777', machine_ref: 'sgm-04', actual_end_time: '2026-11-20T08:00:00Z' } },
  ];
  const u = userExports(['erp-lots', 'erp-bde'], ['CH-9'], NOW, pool, caseWindow(pool, ['CH-9'], NOW));
  assert.deepEqual(u.files.map((f) => [f.name, f.rows]), [['erp-lots.csv', 1]]);
  assert.equal(u.followed, undefined);
});

test('E7 an entry without a key and a range placeholder do not stop or fool the check (own runs 21.11.)', async () => {
  const r = { anchor: { type: 'InspectionLot', id: 'QMLOT-7' }, entries: [...rec.entries, { informationObjectType: 'Article', object: { id: null, sourceId: 'erp' }, data: {} }] };
  const c = await claimCheck('QMLOT-7 tested CH-sgm-04-001; lots CH-sgm-04-xxx.', r as never, async () => false);
  assert.deepEqual(c.proven, ['CH-sgm-04-001', 'QMLOT-7']);
  assert.deepEqual(c.unknown, []);
});

test('E8 a key is searched as a whole word: cnc-01 does not find cnc-016, but finds "cnc-01" inside a longer reference', () => {
  const pool = [
    { sourceId: 'erp-bde', id: 'B1', data: { machine_ref: 'cnc-01' } },
    { sourceId: 'erp-bde', id: 'B2', data: { machine_ref: 'cnc-016' } },
    { sourceId: 'erp-qm', id: 'Q1', data: { lot_no: 'QMLOT-P-cnc-01-2026' } },
  ];
  const u = userExports(['erp-bde', 'erp-qm'], ['cnc-01'], Date.now(), pool);
  assert.deepEqual(u.files.map((f) => [f.name, f.rows]), [['erp-bde.csv', 1], ['erp-qm.csv', 1]]);
});

test('E9 the anchor machine under another name is proven, another known machine is not tied', async () => {
  const r = { anchor: { type: 'Machine', id: 'cnc-01' }, entries: [{ informationObjectType: 'BdeConfirmation', object: { id: 'BDE-1', sourceId: 'bde' }, data: {} }] };
  const c = await claimCheck('cnc-001 stopped after BDE-1; cnc-008 ran on.', r, async (id) => (id === 'cnc-001' ? 'anchor' : id === 'cnc-008'));
  assert.deepEqual(c.proven, ['BDE-1', 'cnc-001']);
  assert.deepEqual(c.unrelated, ['cnc-008']);
});

// owner 22.11.2026 („die bewertung der antwort unten ist sinnfrei“): the core facts of the case from the work record, and whether an answer states them
// PIN MOVED E10–E18 fixtures (opt-b3 24.11.2026, owner „die punkteverteilung bitte detailliert prüfen ob nicht fehler drin sind“): the core facts
// are the CASE's own objects (entries that name the anchor or that the anchor names, and the NCRs that record one of them) — the fixtures
// now carry the reference to the case that every real record entry carries (the order, the inspection lot)
test('E10 the fact check: case, machine (any of its names), counts and decisions, sums — the same rule for any text', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-100' }, entries: [
    { informationObjectType: 'BdeConfirmation', object: { id: 'RK-1' }, data: { production_order_no: 'PO-100', machine_ref: 'sgm-004', good_qty: 1200, scrap_qty: 3 } },
    { informationObjectType: 'BdeConfirmation', object: { id: 'RK-2' }, data: { production_order_no: 'PO-100', machine_ref: 'sgm-004', good_qty: 800, scrap_qty: 2 } },
    { informationObjectType: 'MaterialLot', object: { id: 'L1' }, data: { order: 'PO-100' } }, { informationObjectType: 'MaterialLot', object: { id: 'L2' }, data: { order: 'PO-100' } },
    { informationObjectType: 'InspectionLot', object: { id: 'Q1' }, data: { order: 'PO-100', decision: 'ACCEPT' } }, { informationObjectType: 'InspectionLot', object: { id: 'Q2' }, data: { order: 'PO-100', decision: 'REJECT' } },
  ] };
  const m = (raw: string) => (/^sgm-0*4$/.test(raw) ? 'factory.werk1.sgm.line-a.sgm-004' : undefined);
  const good = factCheck('The order ran on sgm-04 (the ERP name): 2 lots, 2 inspection lots — 1 accept, 1 reject; 2,000 good, 5 scrap.', r, m);
  assert.equal(good.hits, good.facts.length, JSON.stringify(good.facts));
  const poor = factCheck('The order ran on some press. Lots were made.', r, m);
  assert.equal(poor.hits, 0, JSON.stringify(poor.facts));
  assert.ok(good.facts.some((f) => f.label === 'good parts confirmed' && f.expect === '2,000'));
});

test('E11 the NCR of the case (UNS-as-Code 0.7.10: an OperationsEvent of the record) is a core fact — named by its number', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'InspectionLot', id: 'QMLOT-O-1' }, entries: [
    { informationObjectType: 'InspectionLot', object: { id: 'QMLOT-O-1' }, data: { order: 'PO-100', decision: 'REJECT' } },
    { informationObjectType: 'OperationsEvent', isa95InformationObjectType: 'Operations Event', object: { id: 'NCR-AUTO-QMLOT-O-1' }, data: { defect_code: 'UR-CRITICAL-FAIL', record_object_ref: 'QMLOT-O-1' } },
  ] };
  const said = factCheck('NCR-AUTO-QMLOT-O-1 records the reject of QMLOT-O-1.', r, () => undefined);
  assert.ok(said.facts.some((f) => f.label === 'nonconformance report (NCR)' && f.hit), JSON.stringify(said.facts));
  const not = factCheck('There is no NCR for QMLOT-O-1.', r, () => undefined);
  assert.ok(not.facts.some((f) => f.label === 'nonconformance report (NCR)' && !f.hit));
});

test('E12 an ID written short with … counts when its start and end are the ID\'s; the case itself is no fact (it is in the question)', async () => {
  const { factCheck, idStated } = await import('../src/main/export-lane.ts');
  const id = 'NCR-AUTO-QMLOT-P-cnc-03-_V4_14-0303-001-2026-11-20T1947';
  assert.ok(idStated('That rejection raised NCR-AUTO-QMLOT-P-…T1947, category UR', id));
  assert.ok(idStated('(NCR-AUTO-QMLOT-P-cnc-03-…-1947), reason', id));
  assert.ok(!idStated('NCR-AUTO-QMLOT-P-…T2052', id), 'another end is another ID');
  assert.ok(!idStated('NC…7', id), 'too short to say which');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: [{ informationObjectType: 'OperationsEvent', object: { id }, data: { order: 'PO-1' } }] };
  const f = factCheck('NCR-AUTO-QMLOT-P-…T1947 was raised.', r, () => undefined);
  assert.deepEqual(f.facts.map((x) => [x.label, x.hit]), [['nonconformance report (NCR)', true]]);
});

test('E13 more than three NCRs: the count must stand with "NCR" in one sentence, and "no NCR" is no hit (own 8D run 23.11. on 62c883b: the export answer said "6 rejected. … There is no NCR" and scored the NCR fact)', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: Array.from({ length: 6 }, (_, i) => ({ informationObjectType: 'OperationsEvent', object: { id: `NCR-AUTO-QMLOT-A-${i}` }, data: { order: 'PO-1' } })) };
  const hit = (t: string) => factCheck(t, r, () => undefined).facts.find((f) => f.label === 'nonconformance reports (NCR)')!.hit;
  assert.equal(hit('79 accepted, 14 sent to rework and 6 rejected. Only D2–D4 can be drafted. There is no NCR, so the 8D cannot be issued.'), false);
  assert.equal(hit('Every rejection opened an automatic NCR.\n| 6 automatic NCRs, all "UR-CRITICAL-FAIL" |'), true);
  assert.equal(hit('NCRs raised: 6, one per rejected lot.'), true);
  assert.equal(hit('No NCR was raised for the 6 rejected lots.'), false);
});

test('E14 a sentence that only supposes an NCR is no hit (own 8D run 23.11. on PROD: "An NCR would be raised from the 10 rejected and 32 rework inspection lots")', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, entries: Array.from({ length: 10 }, (_, i) => ({ informationObjectType: 'OperationsEvent', object: { id: `NCR-AUTO-QMLOT-A-${i}` }, data: { order: 'PO-1' } })) };
  const hit = (t: string) => factCheck(t, r, () => undefined).facts.find((f) => f.label === 'nonconformance reports (NCR)')!.hit;
  assert.equal(hit('No NCR names this order (sim-v5-qms-ncr.csv has no match). An NCR would be raised from the 10 rejected and 32 rework inspection lots.'), false);
  assert.equal(hit('The 10 rejected inspection lots each raised an automatic NCR, 10 NCRs in all.'), true);
});

test('E15 the model lane\'s notes say per file that every row is in the work record, of which type and by which path (own 8D run 23.11.: the NCR file was searched for the order number)', async () => {
  const { recordFiles } = await import('../src/main/record-files.ts');
  const rec = { workRecordSpecificationID: '8d-order', anchor: { type: 'ProductionOrder', id: 'PO-1' }, notes: ['a note'], entries: [
    { informationObjectType: 'OperationsEvent', object: { class: 'OperationsEvent', id: 'NCR-1', sourceId: 'sim-v5-qms-ncr' }, data: { record_object_ref: 'QL-1' },
      path: [{ from: 'ProductionOrder', relationship: null, to: 'InspectionLot', direction: 'in', proven: false }, { from: 'InspectionLot', relationship: 'RECORDS', to: 'OperationsEvent', direction: 'in', proven: true }] },
  ] };
  const n = recordFiles(rec).notes;
  assert.equal(n.length, 2);
  assert.match(n[0]!, /^sim-v5-qms-ncr\.csv: 1 row, every one in the work record 8d-order of ProductionOrder PO-1 — 1 × OperationsEvent reached by InspectionLot → a field value → ProductionOrder \(by value, not proven\); OperationsEvent → RECORDS → InspectionLot \(proven\)$/);
  assert.equal(n[1], 'work record: a note');
});

test('E16 the period of a site record: the earliest from of its views\' requests and their classes (own morning run 23.11.: the exports held only the last hours; every system since yesterday ran out of memory)', async () => {
  const { periodOf } = await import('../src/main/record-files.ts');
  assert.deepEqual(periodOf({ views: { window: { subject: 'unsac.query.window', request: { class: 'BdeConfirmation', from: '2026-11-22T23:00:00.000Z', to: '2026-11-23T23:16:40Z' } }, signals: { machines: [{ element: 'sgm-006', request: { from: '2026-11-23T01:00:00Z' } }] } } }), { from: Date.parse('2026-11-22T23:00:00.000Z'), classes: ['BdeConfirmation'] });
  assert.equal(periodOf({ views: {} }), undefined);
  assert.equal(periodOf(undefined), undefined);
});

test('E17 a type the record says did not come whole is no fact (own 8D run 24.11.: no inspection lot and no NCR came, the counts named 421 and 23)', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, complete: false, notes: ['not all entries came: InspectionLot: 0 of 421 entries came', 'not all entries came: OperationsEvent: 0 of 23 entries came'],
    entries: [...Array.from({ length: 3 }, (_, i) => ({ informationObjectType: 'MaterialLot', object: { id: `CH-${i}` }, data: { order: 'PO-1' } }))] };
  const f = factCheck('3 lots.', r, () => undefined);
  assert.deepEqual(f.facts.map((x) => x.label), ['number of material lots']);
});

test('E18 a record UNSaC calls incomplete (its walk stopped at the time budget) gives no counts to score — the machine still (opt-73 24.11.: "walk stopped after 20000 ms")', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'PO-1' }, complete: false, notes: ['walk stopped after 20000 ms'],
    entries: [{ informationObjectType: 'BdeConfirmation', object: { id: 'B1' }, data: { production_order_no: 'PO-1', machine_no: 'sgm-005', good_qty: 5, scrap_qty: 1 } }, ...Array.from({ length: 3 }, (_, i) => ({ informationObjectType: 'MaterialLot', object: { id: `CH-${i}` }, data: { order: 'PO-1' } }))] };
  const f = factCheck('sgm-005 made 5 good and 1 scrap in 3 lots.', r, (n) => (n === 'sgm-005' ? 'werk1.sgm-005' : undefined));
  assert.deepEqual(f.facts.map((x) => x.label), ['machine that actually ran']);
});

test('E19 the case\'s own objects per Use Case (own runs 24.11.): a lot trace counts the inspection lots that name the lot, not all of its confirmation; a breakdown scores the machine\'s last order, not the machines and sums of every confirmation', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const lot = { anchor: { type: 'MaterialLot', id: 'CH-1' }, entries: [
    { informationObjectType: 'MaterialLot', object: { id: 'CH-1' }, path: [], data: { segment_response_ref: 'RK-1', job_order_ref: 'PO-1.10' } },
    { informationObjectType: 'SegmentResponse', object: { id: 'RK-1' }, data: { machine_ref: 'sgm-01' } },
    { informationObjectType: 'InspectionLot', object: { id: 'Q-own' }, data: { material_lot_ref: 'CH-1', segment_response_ref: 'RK-1', decision: 'ACCEPT' } },
    ...Array.from({ length: 5 }, (_, i) => ({ informationObjectType: 'InspectionLot', object: { id: `Q-${i}` }, data: { material_lot_ref: `CH-x${i}`, segment_response_ref: 'RK-1', decision: 'REJECT' } })),
  ] };
  const m = (r: string) => (/^sgm-0*1$/.test(r) ? 'werk1.sgm-001' : undefined);
  const f = factCheck('Lot CH-1 ran on sgm-001; 1 inspection lot tests it, ACCEPT.', lot, m);
  assert.deepEqual(f.facts.map((x) => [x.label, x.expect, x.hit]), [['machine that actually ran', 'sgm-001 = sgm-01', true], ['number of inspection lots', '1', true], ['inspection lots decided ACCEPT', '1', true]]);
  const mach = { anchor: { type: 'Machine', id: 'cnc-002' }, entries: [
    { informationObjectType: 'BdeConfirmation', object: { id: 'B1' }, data: { machine_no: 'cnc-002', production_order_no: 'CO-OLD', actual_end_time: '2026-11-20T10:00:00Z', good_qty: 5 } },
    { informationObjectType: 'BdeConfirmation', object: { id: 'B2' }, data: { machine_no: 'cnc-002', production_order_no: 'CO-LAST', actual_end_time: '2026-11-23T21:01:00Z', good_qty: 7 } },
    { informationObjectType: 'BdeConfirmation', object: { id: 'B3' }, data: { machine_no: 'press-02', production_order_no: 'CO-LAST', actual_end_time: '2026-11-23T22:00:00Z', good_qty: 9 } },
  ] };
  const b = factCheck('cnc-002 stopped after its last part for CO-LAST.', mach, (r) => (/^cnc-0*2$/.test(r) ? 'werk1.cnc-002' : r === 'press-02' ? 'werk1.press-02' : undefined));
  assert.deepEqual(b.facts.map((x) => [x.label, x.expect, x.hit]), [['its last order', 'CO-LAST', true]]);
});

test('E20 the case\'s single lot, order and job order are facts by number (own NCR run 24.11.: only the machine and the NCR were scored, not the lot and order the question asks for)', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'InspectionLot', id: 'Q-1' }, entries: [
    { informationObjectType: 'InspectionLot', object: { id: 'Q-1' }, path: [], data: { material_lot_ref: 'CH-7', production_order_ref: 'CO-9', decision: 'REJECT' } },
    { informationObjectType: 'MaterialLot', object: { id: 'CH-7' }, data: { order: 'CO-9' } },
    { informationObjectType: 'ProductionOrder', object: { id: 'CO-9' }, data: {} },
  ] };
  const f = factCheck('The reject covers lot CH-7 of order CO-9.', r, () => undefined);
  assert.deepEqual(f.facts.map((x) => [x.label, x.expect, x.hit]), [['its material lot', 'CH-7', true], ['its production order', 'CO-9', true]]);
});

test('E21 an event\'s effective_time is its time (an NCR in the period export); sim-v5-erp-… is the ERP (own NCR run 24.11.: 1 of the period\'s NCRs, the article master read as a shop-floor export)', () => {
  const pool = [
    { sourceId: 'qms', id: 'Q-1', data: { lot_no: 'Q-1', created_at: '2026-11-20T08:00:00Z' } },
    { sourceId: 'qms-ncr', id: 'N-1', data: { record_object_ref: 'Q-1', effective_time: '2026-11-20T08:01:00Z' } },
    { sourceId: 'qms-ncr', id: 'N-2', data: { record_object_ref: 'Q-9', effective_time: '2026-11-20T12:00:00Z' } },
    { sourceId: 'sim-v5-erp-articles', id: 'A-1', data: { article_no: 'A-1', effective_start: '2026-11-20T00:00:00Z' } },
  ];
  const win = caseWindow(pool, ['Q-1'], NOW);
  const u = userExports(['qms', 'qms-ncr', 'sim-v5-erp-articles'], ['Q-1'], NOW, pool, win);
  assert.deepEqual(u.files.map((f) => [f.name, f.rows]), [['qms.csv', 1], ['qms-ncr.csv', 2]]);
  assert.match(u.recipe.find((r) => r.system === 'sim-v5-erp-articles')!.search, /ERP queried/);
});

test('E22 a breakdown without confirmations scores the newest job order\'s order; a file name is no ID (own breakdown run 24.11., sgm-04)', async () => {
  const { factCheck, claimCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'Machine', id: 'sgm-04' }, entries: [
    { informationObjectType: 'JobOrder', object: { id: 'CO-A.10' }, data: { machine_ref: 'sgm-04', production_order_no: 'CO-A', actual_end_time: '2026-11-14T10:00:00Z' } },
    { informationObjectType: 'JobOrder', object: { id: 'CO-B.10' }, data: { machine_ref: 'sgm-04', production_order_no: 'CO-B', actual_end_time: '2026-11-23T13:31:00Z' } },
  ] };
  const f = factCheck('Its last order CO-B finished at 14:31.', r, (n) => (/^sgm-0*4$/.test(n) ? 'werk1.sgm-004' : undefined));
  assert.deepEqual(f.facts.map((x) => [x.label, x.expect, x.hit]), [['its last order', 'CO-B', true]]);
  const c = await claimCheck('Limits from sgm-004.settings.json; order CO-B.', r, async () => false);
  assert.deepEqual(c.unknown, []);
});

test('E23 the breakdown\'s last order is the production order, not a job order id; naming either counts (own breakdown run 24.11.)', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'Machine', id: 'sgm-04' }, entries: [
    { informationObjectType: 'JobOrder', object: { id: 'CO-B.10' }, data: { machine_ref: 'sgm-04', work_order: 'CO-B.10', actual_end_time: '2026-11-23T13:31:00Z' } },
  ] };
  const m = (n: string) => (/^sgm-0*4$/.test(n) ? 'werk1.sgm-004' : undefined);
  assert.deepEqual(factCheck('The last order was CO-B.', r, m).facts.map((x) => [x.expect, x.hit]), [['CO-B', true]]);
  assert.deepEqual(factCheck('Job order CO-B.10 ended at 14:31.', r, m).facts.map((x) => [x.expect, x.hit]), [['CO-B', true]]);
});

// QA review v0.3.0-rc6 (rockwell-01 stopped): both answers named the running order (ERP job order status Running) and scored ✗, because
// the evaluation expected the order of the newest confirmation — the question asks for the running order
test('E23 a stopped machine with a job order in status Running: that order is the fact, not the newest confirmation\'s', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'Machine', id: 'rk-01' }, entries: [
    { informationObjectType: 'BdeConfirmation', object: { id: 'B9' }, data: { machine_no: 'rk-01', production_order_no: 'CO-NEWEST-CONF', actual_end_time: '2026-11-27T21:01:00Z' } },
    { informationObjectType: 'JobOrder', object: { id: 'CO-RUN.10' }, data: { machine_ref: 'rk-01', production_order_no: 'CO-RUN', status: 'Running', actual_start_time: '2026-11-12T20:26:00Z' } },
    { informationObjectType: 'JobOrder', object: { id: 'CO-DONE.10' }, data: { machine_ref: 'rk-01', production_order_no: 'CO-DONE', status: 'Completed', actual_end_time: '2026-11-26T10:00:00Z' } },
  ] };
  const m = (n: string) => (/^rk-0*1$/.test(n) ? 'werk1.rk-01' : undefined);
  const f = factCheck('Running order: CO-RUN, operation 1020, status Running.', r, m);
  assert.deepEqual(f.facts.map((x) => [x.label, x.expect, x.hit]), [['its running order', 'CO-RUN', true]]);
  const g = factCheck('Its last order was CO-NEWEST-CONF.', r, m);
  assert.deepEqual(g.facts.map((x) => [x.label, x.expect, x.hit]), [['its running order', 'CO-RUN', false]]);
});

// QA review v0.3.0-rc6 (8D): the answer named both NCRs as "auto-NCR for rejected piece lot QMLOT-A-…-001262" and scored ✗ — an NCR
// records its inspection lot (a value of the NCR that is another entry of the case), so naming the NCR by that lot names it; no id
// convention of a system is read
test('E24 an NCR named by the inspection lot it records counts; the lot alone, or a denial, does not', async () => {
  const { factCheck } = await import('../src/main/export-lane.ts');
  const r = { anchor: { type: 'ProductionOrder', id: 'CO-1' }, entries: [
    { informationObjectType: 'InspectionLot', object: { id: 'QMLOT-A-rk-01-rk-01-001262' }, data: { order: 'CO-1', decision: 'REJECT' } },
    { informationObjectType: 'OperationsEvent', object: { id: 'NCR-7731' }, data: { order: 'CO-1', record_object_ref: 'QMLOT-A-rk-01-rk-01-001262' } },
  ] };
  const said = factCheck('| NCR 1: auto-NCR for rejected piece lot QMLOT-A-rk-01-rk-01-001262, category critical |', r, () => undefined);
  assert.ok(said.facts.some((f) => f.label === 'nonconformance report (NCR)' && f.hit), JSON.stringify(said.facts));
  const lotOnly = factCheck('Lot QMLOT-A-rk-01-rk-01-001262 was rejected.', r, () => undefined);
  assert.ok(lotOnly.facts.some((f) => f.label === 'nonconformance report (NCR)' && !f.hit), JSON.stringify(lotOnly.facts));
  const denied = factCheck('There is no NCR for lot QMLOT-A-rk-01-rk-01-001262.', r, () => undefined);
  assert.ok(denied.facts.some((f) => f.label === 'nonconformance report (NCR)' && !f.hit), JSON.stringify(denied.facts));
});

test('a machine\'s keys are read over a big pool with the event loop let through, to the same keys', async () => {
  const big = Array.from({ length: 20000 }, (_, i) => ({ sourceId: 'erp-bde', id: `R-${i}`, data: { machine_ref: i === 15000 ? 'sgm-04' : `xyz-${i}` } }));
  // PIN MOVED (LEAD, 02.12.2026, K1 night 2 — r031-user-exports-no-stall): was "the loop ran >= 5 times", the count the old step of 2,000
  // rows gave over 20,000 rows; the steps are now sliced by time (15 ms of work, views/stepped.ts), so the count follows the machine's
  // speed. What the test is for — the app stays responsive during the pass — is now asserted directly, and stricter: the event loop ran
  // during the pass, and no gap between two of its turns reached 50 ms (a 300 ms step would have passed the old count)
  let ticks = 0, gap = 0, last = performance.now();
  const timer = setInterval(() => { ticks++; const t = performance.now(); gap = Math.max(gap, t - last); last = t; }, 0);
  const keys = await userKeysAsync(big, 'Machine', 'sgm-004');
  clearInterval(timer);
  assert.deepEqual(keys.sort(), ['sgm-004', 'sgm-04']);
  assert.ok(ticks >= 1 && gap < 50, `the loop ran ${ticks} times during the pass, the longest gap ${Math.round(gap)} ms`);
});
