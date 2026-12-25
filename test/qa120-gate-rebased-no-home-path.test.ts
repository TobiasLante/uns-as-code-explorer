import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The harness script lives in a public repository, so it must not carry a
// user's absolute home path; the worker clone is addressed relative to the
// login directory of the host taken from env.sh.
test('gate-rebased.sh has no hardcoded home directory', () => {
  const file = fileURLToPath(new URL('../briefs/local/gate-rebased.sh', import.meta.url));
  const text = readFileSync(file, 'utf8');
  assert.doesNotMatch(text, /\/home\/[A-Za-z0-9_.-]+/);
});
