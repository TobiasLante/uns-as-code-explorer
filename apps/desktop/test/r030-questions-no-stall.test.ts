// 0.3.0 (QA compare stage, release 0.2.24, 27.11.2026: the main process stalled 1–5 s in nearly every 10 s window while Compare ran, worst
// 44 s; profiled on the demo: the Compare questions — asked by the page once a minute and at every Run both — went over every record and
// every topic in one go, 3–7 s each time): compareQuestions lets the event loop through — the longest stall stays under 300 ms with
// 250 k records and 100 k topics, and the questions are the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareQuestions } from '../src/main/compare.ts';

const model = {
  convention: { json: {} }, profiles: [],
  contract: { json: { nodes: { ProductionOrder: { key: 'order_no', profile: 'po' }, BdeConfirmation: { key: 'confirmation_no', profile: 'bde' }, InspectionLot: { key: 'lot_no', profile: 'qm' } },
    edges: [{ type: 'ACTUAL_EQUIPMENT', from: 'BdeConfirmation', to: ['Machine'] }] } },
  sites: [{ name: 'werk1', instances: [{ id: 'sgm-01', code: 'sgm-01' }], files: [], sources: [{ sourceId: 'erp-orders', json: { profileRef: 'po' } }, { sourceId: 'erp-bde', json: { profileRef: 'bde' } }, { sourceId: 'qms', json: { profileRef: 'qm' } }] }],
};
const N = 250_000;
const recs = Array.from({ length: N }, (_, i) => {
  const order = `CO-${i % 2999}`;
  if (i % 50 === 0) return { sourceId: 'erp-orders', id: order + '-' + i, keyValue: order, label: 'ProductionOrder', receivedAt: i, data: { order_no: order, status: 'RELEASED', machine_ref: 'sgm-01' } };
  if (i % 7 === 0) return { sourceId: 'qms', id: `QL-${i}`, keyValue: `QL-${i}`, label: 'InspectionLot', receivedAt: i, data: { lot_no: `QL-${i}`, order_ref: order, decision: i % 21 === 0 ? 'REJECT' : 'ACCEPT', machine_ref: 'sgm-01' } };
  return { sourceId: 'erp-bde', id: `BDE-${i}`, keyValue: `BDE-${i}`, label: 'BdeConfirmation', receivedAt: i, data: { confirmation_no: `BDE-${i}`, production_order_no: order, machine_ref: 'sgm-01', good_qty: i % 40, shift: 'FS', started_at: new Date(1764000000000 + i * 1000).toISOString() } };
});
const topics = Array.from({ length: 100_000 }, (_, i) => ({ topic: `factory.werk1.sgm.line-a.sgm-01.m${i}`, samples: [], resolution: { kind: 'property', instance: { id: 'sgm-01', code: 'sgm-01' }, property: { name: 'x' } } }));
const session = { records: () => ({ all: () => [...recs] }), topics: () => topics, loadRecords: async () => 0 } as never;

test('Q1 the Compare questions never stall the app: 250 k records, 100 k topics, longest stall < 300 ms', async () => {
  let max = 0, last = Date.now();
  const t = setInterval(() => { max = Math.max(max, Date.now() - last - 10); last = Date.now(); }, 10);
  let qs: Awaited<ReturnType<typeof compareQuestions>>;
  // the ticker gets one more turn after the questions, so a stall at their end is measured too
  try { qs = await compareQuestions(session, model as never, 'werk1'); await new Promise((r) => setTimeout(r, 50)); } finally { clearInterval(t); }
  // the questions are still made from the data: the 8D for an order that ran and was rejected, the NCR for a rejected inspection lot
  assert.ok(qs.some((q) => q.id === '8d' && /CO-\d+/.test(q.en)), JSON.stringify(qs.map((q) => q.id)));
  assert.ok(qs.some((q) => q.id === 'ncr'), JSON.stringify(qs.map((q) => q.id)));
  assert.ok(max < 300, `longest stall ${max} ms`);
});
