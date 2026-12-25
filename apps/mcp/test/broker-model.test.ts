// the model that comes over the broker has no folder and no clone: the server names that instead of failing on a missing path
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';

test('--model uns-as-code: is refused by name', () => {
  const main = join(import.meta.dirname, '..', 'src', 'main.ts');
  const r = spawnSync(process.execPath, ['--import', 'tsx', main, '--model', 'uns-as-code:'], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8', timeout: 60_000 });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /name a model folder or git URL with --model/);
});
