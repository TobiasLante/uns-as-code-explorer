// Owner 26.11.2026 testing the public 0.2.23-rc5 (Compare, 8D): the evaluation listed the order's three NCRs as core facts and marked both
// answers ✗ — the 8D question never asked for them. The evaluation scores the NCRs that record the case's lots (factCheck), so the question
// must ask for them:
//   N1 the 8D question names the nonconformance reports (NCRs), in English and in German
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-8d-ncr-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type R = { stream?: string; subject: string; time: string; data: string };

test('N1 the 8D question asks for the NCRs the evaluation scores', async () => {
  const lines = readFileSync(join(root, 'fixtures', 'mcp', 'werk1-20261117T2018Z', 'recording.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as R);
  const { createHandlers } = await import('../src/main/handlers.ts');
  const h = createHandlers({}) as unknown as H;
  const d = mkdtempSync(join(dir, 'model-'));
  execFileSync('git', ['init', '-q', d]);
  execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']);
  assert.equal((await h['useModel']!(d, 'fixture-core630-66e00d7', 'werk1')).ok, true);
  await h['ingestForTest']!(lines.map((r) => ({ topic: r.subject, payload: r.data, receivedAt: Date.parse(r.time), stream: r.stream })));
  const q = ((await h['compareQuestions']!()) as { id: string; en: string; de: string }[]).find((x) => x.id === '8d')!;
  assert.ok(q, 'an 8D question');
  assert.match(q.en, /nonconformance reports? \(NCRs?\)/);
  assert.match(q.de, /Abweichungsbericht\w* \(NCR\)/);
});

// rc5 8D run 26.11.2026 against the demo (after N1): both answers named the first NCR in full and the next two by their end only
// ("NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1357 … lots …T1549, …T1740") — the evaluation scored them ✗. The same rule for both answers:
//   N2 an end piece "…<end>" states the ID when the ID's stem (all before that end) is written in full in the same answer
//   N3 the twin: an end piece alone, with no stem anywhere in the answer, states nothing; nor does an end that is not the ID's
test('N2/N3 a series of IDs shortened to their ends after the first in full', async () => {
  const { idStated } = await import('../src/main/export-lane.ts');
  const t = 'Three auto-NCRs: NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1357, …T1549 and ...T1740, all UR-CRITICAL-FAIL.';
  assert.equal(idStated(t, 'NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1549'), true);
  assert.equal(idStated(t, 'NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1740'), true);
  assert.equal(idStated('three auto-NCRs (…T1357, …T1549)', 'NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1549'), false);
  assert.equal(idStated(t, 'NCR-AUTO-QMLOT-A-sgm-01-2026-11-26T1800'), false);
  assert.equal(idStated(t, 'NCR-AUTO-QMLOT-A-sgm-02-2026-11-26T1549'), false);
});
