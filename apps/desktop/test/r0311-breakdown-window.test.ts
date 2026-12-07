// Desktop oracle 0.3.1 K4 "breakdown reads the window before the stop" — written BEFORE the code; never edit it to make it pass.
// Owner 01.12.2026 (stability criterion K4, answer "2"): the breakdown question reads only a time window before the stop, 48 hours; complete
// means every record in that window within the time limit. Measured on the demo installation the same day: the breakdown record of rockwell-01
// without a window read the whole history (2,202 records in 120 s, hub late) and never came whole. B2MML 0701 has no field for a window
// length (WorkRecord EffectiveTimestamp / EffectiveEndDate name the span a record covers), so the window is a parameter of the query
// (from / to of unsac.query.record), set by the one who asks: the Explorer.
//   W1 a stopped machine: the breakdown question carries the window from the stop time back 48 h (to = the time of the status that says
//      the machine is not running), and its text names that window so the other lane asks the same span
//   W2 a machine that runs: the window is the 48 h up to now
//   W3 the work record request of a question carries its window (from / to as ISO times); a question without a window asks as before
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-k4-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Q = { id: string; en: string; de: string; window?: { from: string; to: string } };
const H48 = 48 * 3600_000;

type Rec = { stream?: string; subject: string; time: string; data: string };
async function questions(edit?: (recs: Rec[]) => Rec[]): Promise<Q[]> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  const recs = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Rec);
  await h['ingestForTest']!((edit ? edit(recs) : recs).map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  return (await h['compareQuestions']!()) as Q[];
}
const status = (machine: string, value: string, time: string) => (recs: Rec[]): Rec[] => [...recs, {
  stream: 'FACTORY_TRANSACTIONAL', time, subject: `factory.werk1.sgm.line-a.${machine}.InjectionMoldingMachine.event.Act_Status_Machine`,
  data: JSON.stringify({ attr: 'Act_Status_Machine', delivery: 'transactional', element_id: machine, quality: 'Good', timestamp: time, value }),
}];

test('W1 a stopped machine: the 48 h before the stop', async () => {
  const stop = '2026-11-17T20:34:00.000Z';
  const b = (await questions(status('sgm-005', 'STOPPED', stop))).find((q) => q.id === 'breakdown')!;
  assert.match(b.en, /has stopped/, b.en);
  assert.ok(b.window !== undefined, 'the breakdown question carries a window');
  assert.equal(b.window.to, stop);
  assert.equal(Date.parse(b.window.to) - Date.parse(b.window.from), H48);
  // both lanes ask the same span: the question names it in both languages
  for (const text of [b.en, b.de]) assert.ok(text.includes(b.window.from) && text.includes(b.window.to), text);
});

test('W2 a machine that runs: the 48 h up to now', async () => {
  const before = Date.now();
  const b = (await questions(status('sgm-005', 'RUNNING', '2026-11-17T20:34:00.000Z'))).find((q) => q.id === 'breakdown')!;
  assert.match(b.en, /^Check machine \S+:/, b.en);
  assert.ok(b.window !== undefined, 'the breakdown question carries a window');
  const to = Date.parse(b.window.to);
  assert.ok(to >= before - 1000 && to <= Date.now() + 1000, `to is now: ${b.window.to}`);
  assert.equal(to - Date.parse(b.window.from), H48);
});

test('W3 the work record request carries the question\'s window', async () => {
  const { recordRequest } = await import('../src/main/compare.ts');
  const spec = { spec: 'breakdown', anchorType: 'Machine' };
  const window = { from: '2026-11-15T20:34:00.000Z', to: '2026-11-17T20:34:00.000Z' };
  assert.deepEqual(recordRequest(spec, 'sgm-005', { window }), { spec: 'breakdown', anchor: { type: 'Machine', id: 'sgm-005' }, from: window.from, to: window.to });
  assert.deepEqual(recordRequest(spec, 'CO-1', {}), { spec: 'breakdown', anchor: { type: 'Machine', id: 'CO-1' } });
  assert.deepEqual(recordRequest(spec, 'CO-1', undefined), { spec: 'breakdown', anchor: { type: 'Machine', id: 'CO-1' } });
  // both places that ask the record of a question (the preparation and the record asked again after the answers) go through it
  const handlers = readFileSync(join(app, 'src', 'main', 'handlers.ts'), 'utf8');
  assert.equal((handlers.match(/workRecord!?\(\{ spec: (?:wrSpec|spec)\.spec/g) ?? []).length, 0, 'no work record request built by hand in handlers.ts');
});
