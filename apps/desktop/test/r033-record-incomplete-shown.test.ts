// K1 night 3 (04.12.2026, review of 20261203T230035-explorer-nightly-7343dbc, breakdown-diagnosis): UNS-as-Code stopped the work record's
// walk after 60 s (complete:false, notes "walk stopped after 60000 ms — not complete: BdeConfirmation, ProductionOrder"); the preparation
// line said only "132 entries" — the person saw no hint that confirmations and orders were missing. Written BEFORE the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordCountDetail } from '../src/main/handlers.ts';

test('I1 an incomplete record says so in the preparation line, with what is missing and why', () => {
  const d = recordCountDetail({ complete: false, entries: new Array(132).fill({}), notes: ['walk stopped after 60000 ms — not complete: BdeConfirmation, ProductionOrder'] });
  assert.equal(d, '132 entries — not complete: BdeConfirmation, ProductionOrder missing (UNS-as-Code stopped after 60 s)');
});

test('I2 incomplete without a note still says it; a complete record and a site record read as before', () => {
  assert.equal(recordCountDetail({ complete: false, entries: [{}, {}] }), '2 entries — not complete (UNS-as-Code marked the record incomplete)');
  assert.equal(recordCountDetail({ complete: false, entries: [{}], notes: ['source qms did not answer'] }), '1 entries — not complete: source qms did not answer');
  assert.equal(recordCountDetail({ complete: true, entries: new Array(1533).fill({}) }), '1,533 entries');
  assert.equal(recordCountDetail({ complete: true, entries: [], views: { names: {}, signals: {} } }), 'views: names, signals');
  assert.equal(recordCountDetail({ entries: [] }), '0 entries');
});
