// 0.2.0 F1 oracle: openRepo(dir, { localFirst }) — a folder with a local commit ahead of origin is read at the local commit; without the
// option (the app's cache clone) origin wins, as before. Expectations from the git CLI.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRepo } from '../src/index.ts';

let dir = '';
const git = (...a: string[]) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-f1-'));
  execFileSync('git', ['init', '-q', '-b', 'next', dir]);
  mkdirSync(join(dir, 'standard'), { recursive: true });
  writeFileSync(join(dir, 'standard', 'standard.json'), '{"version":"4.2.0"}');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
  git('update-ref', 'refs/remotes/origin/next', 'HEAD');
  writeFileSync(join(dir, 'standard', 'standard.json'), '{"version":"4.3.0"}');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'local');
});
after(() => rmSync(dir, { recursive: true, force: true }));

test('localFirst: the local branch and its file; without it: origin', async () => {
  const local = git('rev-parse', 'refs/heads/next'), origin = git('rev-parse', 'refs/remotes/origin/next');
  assert.notEqual(local, origin);
  const a = openRepo(dir, { localFirst: true }), b = openRepo(dir);
  assert.equal((await a.branch('next'))?.commit, local);
  assert.equal(JSON.parse((await a.read('next', 'standard/standard.json'))!).version, '4.3.0');
  assert.equal((await b.branch('next'))?.commit, origin);
  assert.equal(JSON.parse((await b.read('next', 'standard/standard.json'))!).version, '4.2.0');
});
