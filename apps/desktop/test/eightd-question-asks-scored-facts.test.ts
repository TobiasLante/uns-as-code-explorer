// The evaluation of an 8D answer scores the decisions of the order's inspection lots and the good and scrap parts its confirmations add up to
// (factCheck). An answer can only be marked down for what the question asks, so the question names them, in English and in German.
import { test, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..');
const root = join(app, '..', '..');
const dir = mkdtempSync(join(tmpdir(), 'ux-8d-facts-'));
after(() => rmSync(dir, { recursive: true, force: true }));
type H = Record<string, (...a: unknown[]) => Promise<any>>;
type R = { stream?: string; subject: string; time: string; data: string };

test('the 8D question asks for the decisions and the good and scrap parts the evaluation scores', async () => {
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
  assert.match(q.en, /inspection lots \(with their decisions\)/);
  assert.match(q.en, /good and scrap parts/);
  assert.match(q.de, /Entscheiden/);
  assert.match(q.de, /Gut- und Ausschussteile/);
});
