// UX-G1 oracle (0.2.13): topics in the previous subject form of the convention (model git history, fe6b072) are read with that form and
// marked — not "the model does not know". Real model next @67468a0, real subjects of the demo broker (11.11.2026).
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo, loadModel } from '@uns-explorer/model-git';
import type { Model } from '@uns-explorer/model-git';
import { collectPatterns, resolveTopic } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let model: Model;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ux-prevform-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas.bundle'), 'refs/tags/*:refs/tags/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core600-dcf73d8.bundle'), 'refs/heads/*:refs/heads/*']);
  execFileSync('git', ['-C', dir, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-next-67468a0.bundle'), 'refs/heads/next:refs/heads/fixture-next-67468a0']);
  const repo = openRepo(dir);
  model = await loadModel(repo, (await repo.branch('fixture-next-67468a0'))!);
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('the patterns: the current ones first, then the previous form, marked with when it changed', () => {
  const ps = collectPatterns(model, 'werk1');
  const cur = ps.filter((p) => p.previous === undefined && p.file === 'standard/sync/uns-convention.json');
  const old = ps.filter((p) => p.previous !== undefined);
  assert.ok(cur.length >= 3 && old.length >= 3, `${cur.length} current, ${old.length} previous`);
  assert.ok(ps.indexOf(old[0]!) > ps.indexOf(cur.at(-1)!), 'the previous form only after every current pattern');
  assert.deepEqual([old[0]!.previous!.changedIn.slice(0, 7), old[0]!.previous!.until], ['fe6b072', '2026-10-30T10:34:40.000Z']);
});

test('a business subject of the previous form: a record of its source, marked previous; the current form: not marked', () => {
  const ps = collectPatterns(model, 'werk1');
  const old = resolveTopic('business.factory.erp-bde-confirmations.bde_confirmation.created.BDE-2026-11-10-7276334', model, 'werk1', ps);
  assert.equal(old.kind, 'record');
  assert.equal(old.kind === 'record' && old.source.sourceId, 'erp-bde-confirmations');
  assert.equal(old.previous?.changedIn.slice(0, 7), 'fe6b072');
  const cur = resolveTopic('business.factory.werk1.BdeConfirmation.erp-bde-confirmations.created.BDE-2026-11-11-7316974', model, 'werk1', ps);
  assert.equal(cur.kind, 'record');
  assert.equal(cur.previous, undefined);
});

test('a factory subject of the previous form is marked previous too, whatever it resolves to', () => {
  const ps = collectPatterns(model, 'werk1');
  const r = resolveTopic('factory.werk1.sgm-004.telemetry.hotrunnerTempC#0', model, 'werk1', ps);
  assert.equal(r.previous?.changedIn.slice(0, 7), 'fe6b072', JSON.stringify(r));
  const u = resolveTopic('foo.bar', model, 'werk1', ps);
  assert.deepEqual([u.kind, u.previous], ['unknown', undefined]);
});
