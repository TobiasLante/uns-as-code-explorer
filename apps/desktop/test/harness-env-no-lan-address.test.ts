// The local harness env file lives in a public repository, so it must not carry a private network address of the
// maintainer's machines. The worker host comes from the caller's environment instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const envSh = resolve(import.meta.dirname, '../../../briefs/local/env.sh');

test('env.sh holds no private LAN address', () => {
  const text = readFileSync(envSh, 'utf8');
  assert.doesNotMatch(text, /\b(?:10\.\d+|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d+\.\d+\b/);
});

test('env.sh takes X_H from the environment', () => {
  const run = (host?: string) => execFileSync('bash', ['-c', `HERE=${resolve(envSh, '..')}; . ${envSh}; echo "$X_H"`], {
    env: { PATH: process.env.PATH ?? '', ...(host ? { X_H: host } : {}) }, encoding: 'utf8',
  }).trim();
  assert.equal(run('user@host.example.org'), 'user@host.example.org');
});
