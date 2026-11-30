// UX-G1 oracle (0.2.13, owner 11.11.2026: check Gaps): the demo hub switched its subjects with release 0.7.1-d (10.11.2026 ~23:50) —
// 38,665 business and 337 factory topics in the earlier form were counted "topics the model does not know". The model git holds that
// earlier form: osf-schemas next changed its subject patterns in fe6b072 (30.10.2026) WITHOUT a new convention version (2.0.0 before and
// after). So the previous form is found by the CONTENT of the patterns, not by the version. Fixture: next @67468a0 (thin bundle on core600).
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '../src/index.ts';
import type { Model, ModelRepo } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let repo: ModelRepo;
let next: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-prevconv-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  repo = openRepo(dir);
  const v = (await repo.branch('fixture-next-67468a0'))!;
  assert.ok(v.commit.startsWith('67468a0'), 'the fixture is next @67468a0');
  next = await loadModel(repo, v);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const pats = (j: unknown) => (j as { worlds: Record<string, { sink: { subjectPatterns: Record<string, string> } }> }).worlds;

test('history of a file: the commits that changed it, newest first, with their text', async () => {
  const h = await repo.history!('fixture-next-67468a0', 'standard/sync/uns-convention.json', 5);
  assert.ok(h.length >= 3);
  assert.ok(h[0]!.commit.startsWith('fe6b072'), `newest change ${h[0]!.commit}`);
  assert.ok(h[1]!.commit.startsWith('8aa8816'), `the one before ${h[1]!.commit}`);
  assert.equal(h[0]!.date, '2026-10-30T10:34:40.000Z');
  assert.equal(JSON.parse(h[1]!.text).version, '2.0.0');
});

test('the model in use carries the previous subject form of its convention: found by the patterns, with when it changed', () => {
  const cur = pats(next.convention!.json);
  assert.equal(cur['it']!.sink.subjectPatterns['transactional'], 'business.{enterprise}.{site}.{entity}.{sourceId}.{eventType}.{id}');
  const prev = next.previousConvention!;
  assert.ok(prev, 'previousConvention is set');
  assert.equal(pats(prev.json)['it']!.sink.subjectPatterns['transactional'], 'business.{enterprise}.{sourceId}.{entity}.{eventType}.{id}');
  assert.equal(pats(prev.json)['ot']!.sink.subjectPatterns['telemetry'], 'factory.{site}.{machine}.telemetry.{attr}');
  assert.deepEqual([prev.version, prev.changedIn.slice(0, 7), prev.until], ['2.0.0', 'fe6b072', '2026-10-30T10:34:40.000Z']);
  assert.equal(prev.path, 'standard/sync/uns-convention.json');
});
