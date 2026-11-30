// UX-P6A oracle: openRepo (packages/model-git/src/repo.ts) on a clone of the real model bundle. Every expectation is read
// with the git CLI from the same clone, independently of isomorphic-git.
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo } from '../src/index.ts';
import type { ModelRepo } from '../src/index.ts';

const bundle = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'model', 'osf-schemas.bundle');
let dir = '';
let repo: ModelRepo;
const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-model-'));
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'fetch', '-q', bundle, 'refs/tags/*:refs/tags/*']);
  repo = openRepo(dir);
});
after(() => rmSync(dir, { recursive: true, force: true }));

const RELEASE = /^unsac\/(\d+)\.(\d+)\.(\d+)$/;
function expectedTags() {
  const names = git('tag', '-l').trim().split('\n').filter((t) => RELEASE.test(t));
  const v = (t: string) => RELEASE.exec(t)!.slice(1).map(Number);
  names.sort((a, b) => { const x = v(a), y = v(b); return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!; });
  return names.map((name) => {
    const [commit, ct, author, subject] = git('log', '-1', '--format=%H%x00%ct%x00%an%x00%s', `${name}^{commit}`).trim().split('\0');
    return { name, version: name.slice('unsac/'.length), commit: commit!, date: new Date(Number(ct) * 1000).toISOString(), author: author!, subject: subject! };
  });
}

test('tags: every release tag unsac/x.y.z with commit, date, author, subject — newest version first, other tags ignored', async () => {
  const want = expectedTags();
  assert.ok(want.length > 30, `${want.length} release tags in the bundle`);
  const got = await repo.tags();
  assert.deepEqual(got, want);
  assert.equal(got[0]!.name, 'unsac/10.3.0');
  assert.ok(got.findIndex((t) => t.version === '10.3.0') < got.findIndex((t) => t.version.startsWith('9.')), 'numeric, not text order');
  for (const other of git('tag', '-l').trim().split('\n').filter((t) => !RELEASE.test(t))) {
    assert.ok(!got.some((t) => t.name === other), `not a release: ${other}`);
  }
});

test('read: a file at two tags gives each tag its own text', async () => {
  const path = 'sites/werk1/sources/rest/erp-customer-orders.json';
  const a = await repo.read('unsac/10.3.0', path);
  const b = await repo.read('unsac/10.2.0', path);
  assert.equal(a, git('show', `unsac/10.3.0:${path}`));
  assert.equal(b, git('show', `unsac/10.2.0:${path}`));
  assert.notEqual(a, b);
  for (const p of ['standard/contract.json', 'standard/sync/uns-convention.json', 'sites/werk1/instances/sgm-line-a.instance.json']) {
    assert.equal(await repo.read('unsac/10.3.0', p), git('show', `unsac/10.3.0:${p}`), p);
  }
});

test('read: a missing file is undefined; an unknown tag throws', async () => {
  assert.equal(await repo.read('unsac/10.3.0', 'sites/werk1/nothing-here.json'), undefined);
  assert.equal(await repo.read('unsac/10.3.0', 'sites/nowhere/x.json'), undefined);
  await assert.rejects(repo.read('unsac/0.0.99', 'standard/contract.json'));
  await assert.rejects(repo.list('unsac/0.0.99', 'standard'));
});

test('read: a tag that is not annotated works too', async () => {
  const light = git('for-each-ref', 'refs/tags', '--format=%(objecttype) %(refname:short)').trim().split('\n')
    .filter((l) => l.startsWith('commit ')).map((l) => l.slice('commit '.length));
  assert.ok(light.length >= 1, 'the bundle has a lightweight tag');
  const p = git('ls-tree', '-r', '--name-only', light[0]!).trim().split('\n')[0]!;
  assert.equal(await repo.read(light[0]!, p), git('show', `${light[0]}:${p}`));
});

test('list: every file below a directory, recursive and ascending; a missing directory is []', async () => {
  const ls = (tag: string, d: string) => git('ls-tree', '-r', '--name-only', tag, '--', d).trim().split('\n').filter(Boolean).sort();
  for (const d of ['sites/werk1/instances', 'sites/werk1/sources', 'standard/profiles']) {
    const want = ls('unsac/10.3.0', d);
    assert.ok(want.length > 1, d);
    assert.deepEqual(await repo.list('unsac/10.3.0', d), want, d);
  }
  const oldest = expectedTags().at(-1)!.name;
  assert.deepEqual(await repo.list(oldest, 'standard'), ls(oldest, 'standard'));
  assert.notDeepEqual(ls(oldest, 'standard'), ls('unsac/10.3.0', 'standard'), 'the two tags differ in standard/');
  assert.deepEqual(await repo.list('unsac/10.3.0', 'sites/nowhere'), []);
  assert.deepEqual(await repo.list('unsac/10.3.0', 'standard/contract.json'), [], 'a file is not a directory');
});
