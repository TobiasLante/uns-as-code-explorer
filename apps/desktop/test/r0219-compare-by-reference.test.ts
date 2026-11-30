// Desktop test 0.2.19 rc5 "compare questions by reference" (18.11.2026) — the live check on the demo broker (a big BUSINESS stream): the
// scan held no ProductionOrder and no MaterialLot record, and the compare card offered only the breakdown and the morning report.
//   R1 a session holding only SegmentResponses still gives the 8D question: the order comes from the newest record that names one through
//      a model edge to ProductionOrder (its key property), not from a field name in the code
//   R2 a session holding only an inspection lot that names its material lot (a firstOf alternative of its TESTS edge) gives the lot question
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-cmpref-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Msg = { topic: string; payload: string; receivedAt: number; stream?: string };
const recording = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')
  .map((l) => JSON.parse(l) as { stream?: string; subject: string; time: string; data: string });

async function withOnly(messages: Msg[]): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  assert.equal((await h['ingestForTest']!(messages)).ok, true);
  return h;
}

test('R1 only SegmentResponses: the 8D question names the order they respond to', async () => {
  const sr = recording.filter((r) => r.subject.split('.')[3] === 'SegmentResponse');
  assert.ok(sr.length > 0);
  // SPEC CHANGE (opt-b3, 20.11.2026; owner: „stelle bitte nur fragen zu maschinen die eine edge haben“): the session also holds the signals
  // of the machines that send in the recording; the 8D order is the one of the newest confirmation on such a machine
  const signals = recording.filter((r) => r.subject.startsWith('factory.'));
  const h = await withOnly([...sr, ...signals].map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream! })));
  const out = join(dir, 'x1');
  const ex = await h['exportsFor']!(out);
  assert.equal(ex.ok, true, JSON.stringify(ex));
  assert.deepEqual(readdirSync(out).filter((f) => f !== 'machine-signals.csv'), ['erp-segment-responses.csv'], 'the session holds no order record');
  const q = await h['compareQuestions']!() as { id: string; de: string; en: string; check: string[] }[];
  const eightD = q.find((x) => x.id === '8d');
  assert.ok(eightD, JSON.stringify(q));
  // the order of the newest confirmation, as the recording holds it
  const sending = new Set(signals.map((r) => r.subject.split('.')[4]!).flatMap((m) => [m, m.replace(/-0(\d\d)$/, '-$1')]));
  const onSending = sr.filter((r) => sending.has(String((JSON.parse(r.data) as { data?: Record<string, unknown> }).data?.['equipment_ref'])));
  assert.ok(onSending.length > 0);
  const newest = onSending.reduce((a, b) => (Date.parse(b.time) >= Date.parse(a.time) ? b : a));
  const orderOfNewest = (JSON.parse(newest.data) as { data: Record<string, unknown> }).data['production_order_ref'];
  assert.equal(typeof orderOfNewest, 'string');
  assert.ok(eightD.en.includes(orderOfNewest as string) && eightD.de.includes(orderOfNewest as string), eightD.en);
  assert.equal(q.some((x) => x.id === 'lot'), false, 'no record names a lot');
});

test('R2 only an inspection lot naming its material lot: the lot question names that lot', async () => {
  const t = Date.parse('2026-11-17T20:00:00Z');
  const data = { lot_no: 'QMLOT-T-1', material_lot_ref: 'CH-TEST-0001', decision: 'ACCEPT' };
  const h = await withOnly([{ topic: 'business.factory.werk1.InspectionLot.sim-v5-qms-inspections.created.QMLOT-T-1', receivedAt: t, stream: 'BUSINESS',
    payload: JSON.stringify({ data, entity: 'InspectionLot', eventType: 'created', id: 'QMLOT-T-1', profileRef: 'SMProfile-InspectionLot' }) }]);
  const q = await h['compareQuestions']!() as { id: string; de: string; en: string }[];
  const lot = q.find((x) => x.id === 'lot');
  assert.ok(lot && lot.en.includes('CH-TEST-0001') && lot.de.includes('CH-TEST-0001'), JSON.stringify(q));
});
