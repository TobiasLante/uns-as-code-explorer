// UX-G1/G2 oracle (0.2.13, owner 11.11.2026: check Gaps). On the demo broker with model next, Gaps said "34,992 topics the model does not
// know" — the history of the previous subject form (the hub switched with 0.7.1-d) — and "7 of 18 IT sources send nothing" while the
// scan had read BUSINESS only in part (which sources it saw changed from run to run). Now: topics of the previous form are their own note
// and read with that form; a source counts as silent only when the broker was asked for it (checked), an unasked one in a partly read
// broker is "not seen", not silent. Real model next @67468a0.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '@uns-explorer/model-match';
import { modelGaps } from '../src/index.ts';
import type { ObservedTopic } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-gapsprev-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const topics = (subjects: string[]): ObservedTopic[] => {
  const ps = collectPatterns(model, 'werk1');
  return subjects.map((topic, i) => ({ topic, resolution: resolveTopic(topic, model, 'werk1', ps), lastValue: { data: {} }, at: Date.UTC(2026, 10, 10, 23, 40 + i) }));
};
const SUBJECTS = [
  'business.factory.werk1.ProductionOrder.erp-production-orders.created.PO-1',
  'business.factory.werk1.BdeConfirmation.erp-bde-confirmations.created.B-2',
  'business.factory.erp-bde-confirmations.bde_confirmation.created.B-1',     // previous form, the source also sends now
  'business.factory.erp-material-lots.material_lot.created.L-1',             // previous form only
  'business.factory.erp-material-lots.material_lot.created.L-2',
  'factory.werk1.sgm-004.telemetry.hotrunnerTempC#0',                         // previous form of a machine
  'foo.bar',
];

test('topics of the previous subject form: their own note (per source / machine), not "the model does not know"', () => {
  const g = modelGaps({ model, site: 'werk1', topics: topics(SUBJECTS) });
  const unknown = g.find((x) => x.kind === 'unknown-topics')!;
  assert.deepEqual(unknown.items, ['foo.bar — matches no subject pattern of the model']);
  const prev = g.find((x) => x.kind === 'previous-form')!;
  assert.ok(prev, JSON.stringify(g.map((x) => x.kind)));
  assert.equal(prev.severity, 'note');
  // when the model changed the form, and when the broker last had a message in it (the hub switched later, with its release)
  assert.equal(prev.title, '4 topics in the previous subject form (the model changed it on 2026-10-30 in fe6b072; the broker last 2026-11-10 23:45 UTC)');
  assert.deepEqual(prev.items, ['erp-material-lots: 2 topics, last 2026-11-10 23:44 UTC', 'erp-bde-confirmations: 1 topics, last 2026-11-10 23:42 UTC', 'sgm-004: 1 topics, last 2026-11-10 23:45 UTC']);
});

test('a source heard only in the previous form is silent now, and says so; a source sending now is not silent', () => {
  const g = modelGaps({ model, site: 'werk1', topics: topics(SUBJECTS) });
  const silent = g.find((x) => x.kind === 'silent-sources')!;
  assert.ok(!silent.items.some((i) => i.startsWith('erp-bde-confirmations')), 'sends in the current form');
  assert.ok(!silent.items.some((i) => i.startsWith('erp-production-orders')));
  assert.ok(silent.items.includes('erp-material-lots — only in the previous subject form, last 2026-11-10 23:44 UTC'), silent.items.join(' | '));
  const machines = g.find((x) => x.kind === 'silent-machines')!;
  assert.ok(machines.items.includes('sgm-004 — only in the previous subject form, last 2026-11-10 23:45 UTC'), machines.items.slice(0, 5).join(' | '));
});

test('a partly read broker: a source the broker was asked for and that has nothing is silent; one never asked is "not seen", a note', () => {
  const its = model.sites.find((s) => s.name === 'werk1')!.sources.map((s) => s.sourceId);
  const asked = Object.fromEntries(its.filter((id) => id !== 'sim-v5-erp-articles' && id !== 'erp-production-orders' && id !== 'erp-bde-confirmations').map((id) => [id, 0]));
  const g = modelGaps({ model, site: 'werk1', topics: topics(SUBJECTS), partial: true, checked: asked });
  const silent = g.find((x) => x.kind === 'silent-sources')!;
  assert.ok(!silent.items.some((i) => i.startsWith('sim-v5-erp-articles')), 'not asked → not claimed silent');
  assert.ok(silent.evidence.includes('broker: asked per source after the scan'), silent.evidence.join(' | '));
  const unseen = g.find((x) => x.kind === 'unseen-sources')!;
  assert.deepEqual([unseen.severity, unseen.items], ['note', ['sim-v5-erp-articles']]);
  assert.equal(unseen.title, '1 IT sources not seen in the part of the broker read');
  // the whole broker read (no partial) and nothing asked: silent as before
  const whole = modelGaps({ model, site: 'werk1', topics: topics(SUBJECTS) });
  assert.ok(whole.find((x) => x.kind === 'silent-sources')!.items.includes('sim-v5-erp-articles'));
  assert.equal(whole.find((x) => x.kind === 'unseen-sources'), undefined);
});
