// 0.2.23-rc1 (opt-b3, 24.11.2026) — own six-question run in one app session: the NCR question picked for the lot of sgm-05 ran for a lot
// of cnc-03 — the questions are made from the live data and a newer record replaced the question of its skill between the pick and Run.
// Never edit this test to make it pass.
//   S1 a question once shown stays the question of its skill while the model and the site stay — newer records do not swap it
//   S2 the test bites: on the newer records alone the question of at least one skill would be another one
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-stq-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type Q = { id: string; en: string };

async function withModel(): Promise<H> {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  return h;
}
const recs = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n')
  .map((l) => JSON.parse(l) as { stream?: string; subject: string; time: string; data: string })
  .map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream }));

test('S1 S2 a shown question stays while a newer record comes', async () => {
  const h = await withModel();
  await h['ingestForTest']!(recs);
  const before = await h['compareQuestions']!() as Q[];
  const ncr = before.find((q) => q.id === 'ncr');
  assert.ok(ncr !== undefined, JSON.stringify(before));
  const lot = /QMLOT-[\w-]+?(?=[:\s]|$)/.exec(ncr.en)?.[0] ?? '';
  const src = recs.find((r) => r.topic.includes(lot) || r.payload.includes(lot));
  assert.ok(lot !== '' && src !== undefined, lot);
  // a newer rejected inspection lot of the same kind arrives (the NCR question takes the newest)
  const newer = { ...src, topic: src.topic.split(lot).join(lot + '-N'), payload: src.payload.split(lot).join(lot + '-N'), receivedAt: Math.max(...recs.map((r) => r.receivedAt)) + 60_000 };
  await h['ingestForTest']!([newer]);
  const after_ = await h['compareQuestions']!() as Q[];
  for (const q of before) { const n = after_.find((x) => x.id === q.id); if (n !== undefined) assert.equal(n.en, q.en, q.id); }
  // S2: a fresh app with the newer record asks about the newer lot — the case S1 guards against
  const h2 = await withModel();
  await h2['ingestForTest']!([...recs, newer]);
  const fresh = (await h2['compareQuestions']!() as Q[]).find((q) => q.id === 'ncr');
  assert.ok(fresh !== undefined && fresh.en.includes(lot + '-N'), fresh?.en);
});
