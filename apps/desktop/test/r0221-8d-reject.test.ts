// Desktop oracle 0.2.21 "the 8D example: an order that ran and has a reject" (opt-b3, 19.11.2026) — written BEFORE the code; never edit it to
// make it pass. Owner 19.11.2026 (pasted list, "vor dem nächsten Lauf"): „Einen Auftrag nehmen, der gelaufen ist und ein REJECT hat … Ohne
// Fehler gibt es kein 8D.“ The live run asked an 8D for an in-house planning order with no reject.
//   R1 the 8D question names an order that ran — a record of a profile with an ACTUAL_* edge in the contract (a confirmation) names it — and
//      that an inspection lot with a REJECT (else REWORK) decision names (by its order field, or through its confirmation)
//   R2 the twin: no lot rejects anything → the 8D question falls back as before (an order of the session), never an invented reject
//   R4 (opt-81/owner 20.11.: only 9 machines send — „wir schliessen keine weitere maschine im moment an“): among orders that ran with a
//      reject, one on a machine that sends signals in this session comes first (the 8D needs its signals for D4)
//   R3 the twin: another order is named far more often, also with a sending machine, but has no reject → the 8D order is still the one
//      that ran and has a reject
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-8d-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type R = { stream?: string; subject: string; time: string; data: string };
const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as R);
async function questions(edit: (r: R) => R | undefined = (r) => r) {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const recs = lines.map(edit).filter((r): r is R => r !== undefined);
  await h['ingestForTest']!(recs.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return (await h['compareQuestions']!()) as { id: string; en: string }[];
}
const dataOf = (r: R) => (JSON.parse(r.data) as { data?: Record<string, unknown> }).data ?? {};

test('R1 an order that ran and has a reject', async () => {
  const q = (await questions()).find((x) => x.id === '8d')!;
  const order = /order (\S+):/.exec(q.en)?.[1];
  assert.ok(order, q.en);
  const ran = lines.some((r) => /\.(SegmentResponse|BdeConfirmation)\./.test(r.subject) && Object.values(dataOf(r)).includes(order));
  assert.ok(ran, `${order} ran (a confirmation names it)`);
  const rejected = lines.some((r) => r.subject.includes('.InspectionLot.') && Object.values(dataOf(r)).includes(order) && /^(REJECT|REWORK)$/.test(String(dataOf(r)['decision'])));
  assert.ok(rejected, `${order} has a rejected or reworked inspection lot`);
});

test('R2 no reject anywhere: the 8D question as before, no invented reject', async () => {
  const q = (await questions((r) => (r.subject.includes('.InspectionLot.') && /"(REJECT|REWORK)"/.test(r.data) ? undefined : r))).find((x) => x.id === '8d');
  assert.ok(q !== undefined && /^Write an 8D report/.test(q.en), q?.en);
});

test('R3 a busier order without a reject does not win', async () => {
  const extra: R[] = [];
  const t = lines.at(-1)!.time;
  extra.push({ stream: 'BUSINESS', time: t, subject: 'business.factory.werk1.ProductionOrder.erp-production-orders.created.CO-BUSY-1',
    data: JSON.stringify({ id: 'CO-BUSY-1', entity: 'ProductionOrder', eventType: 'created', data: { production_order_no: 'CO-BUSY-1', machine_ref: 'sgm-05', status: 'Running' } }) });
  for (let i = 0; i < 6000; i++) extra.push({ stream: 'BUSINESS', time: t, subject: `business.factory.werk1.MaterialLot.erp-material-lots.created.CH-BUSY-${i}`,
    data: JSON.stringify({ id: `CH-BUSY-${i}`, entity: 'MaterialLot', eventType: 'created', data: { material_lot_no: `CH-BUSY-${i}`, job_order_ref: 'CO-BUSY-1.10', production_order_ref: 'CO-BUSY-1', machine_ref: 'sgm-05' } }) });
  const all = [...lines, ...extra];
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!(all.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  const q = ((await h['compareQuestions']!()) as { id: string; en: string }[]).find((x) => x.id === '8d')!;
  assert.ok(!/CO-BUSY-1/.test(q.en), q.en);
  assert.match(q.en, /CO-2026-11-07-022600-3200/);
});

test('R4 the reject order on a machine that sends comes first', async () => {
  // a second order that ran (a segment response names it) with REJECTs, on a machine that does NOT send in the recording (sgm-14)
  const t = lines.at(-1)!.time;
  const mk = (subject: string, id: string, data: Record<string, unknown>): R => ({ stream: 'BUSINESS', time: t, subject, data: JSON.stringify({ id, entity: subject.split('.')[3], eventType: 'created', data }) });
  const extra: R[] = [mk('business.factory.werk1.ProductionOrder.erp-production-orders.created.CO-QUIET-1', 'CO-QUIET-1', { production_order_no: 'CO-QUIET-1', machine_ref: 'sgm-14' }),
    mk('business.factory.werk1.SegmentResponse.erp-segment-responses.created.RK-QUIET-1', 'RK-QUIET-1', { segment_response_no: 'RK-QUIET-1', production_order_ref: 'CO-QUIET-1', equipment_ref: 'sgm-14' }),
    ...Array.from({ length: 400 }, (_, i) => mk(`business.factory.werk1.InspectionLot.sim-v5-qms-inspections.created.QL-QUIET-${i}`, `QL-QUIET-${i}`, { lot_no: `QL-QUIET-${i}`, order_ref: 'CO-QUIET-1', machine_ref: 'sgm-14', decision: 'REJECT' }))];
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!([...lines, ...extra].map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  const q = ((await h['compareQuestions']!()) as { id: string; en: string }[]).find((x) => x.id === '8d')!;
  assert.ok(!/CO-QUIET-1/.test(q.en), q.en);
});

// R5 (owner 20.11.: „nur fragen zu maschinen die eine edge haben“; found against core 6.5.0 on the recording: the NCR question named an
// inspection lot of sgm-17 and the lot question a lot of sgm-02 — machines without an edge — because their pool order also ran on sending
// machines): the inspection lot and the lot themselves are tied to a machine that sends (their own machine field, or the record they name)
test('R5 NCR and lot on a machine that sends', async () => {
  const q = await questions();
  const sending = new Set(lines.filter((r) => r.subject.startsWith('factory.')).map((r) => r.subject.split('.')[4]!).flatMap((m) => [m, m.replace(/-0(\d\d)$/, '-$1')]));
  const ncr = q.find((x) => x.id === 'ncr');
  const lot = q.find((x) => x.id === 'lot');
  const machineOfRecord = (id: string) => {
    const r = lines.find((l) => l.subject.endsWith('.' + id));
    if (!r) return [] as string[];
    const d = dataOf(r);
    const own = Object.values(d).filter((v): v is string => typeof v === 'string');
    const via = own.flatMap((v) => { const x = lines.find((l) => l.subject.endsWith('.' + v)); return x ? Object.values(dataOf(x)).filter((y): y is string => typeof y === 'string') : []; });
    return [...own, ...via];
  };
  if (ncr) { const id = /inspection lot (\S+):/.exec(ncr.en)![1]!; assert.ok(machineOfRecord(id).some((v) => sending.has(v)), `${id} on a sending machine`); }
  if (lot) { const id = /Trace lot (\S+) backwards/.exec(lot.en)![1]!; assert.ok(machineOfRecord(id).some((v) => sending.has(v)), `${id} on a sending machine`); }
});
