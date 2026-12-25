import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const briefs = resolve(dirname(fileURLToPath(import.meta.url)), '../../../briefs/local')

// The harness files live in a public repository: no internal host or home path may be written into them.
test('briefs/local scripts carry no internal host or home path', () => {
  for (const f of ['env.sh', 'gate-rebased.sh']) {
    const text = readFileSync(resolve(briefs, f), 'utf8')
    assert.doesNotMatch(text, /192\.168\.\d+\.\d+/, `${f} names an internal address`)
    assert.doesNotMatch(text, /\/home\/[a-z]/, `${f} names a user home path`)
  }
})

// The real worker host and path are per-machine settings: they must be taken from the environment.
test('env.sh takes the worker host and bare repo from the environment', () => {
  const out = execFileSync('bash', ['-c', `HERE="${briefs}"; . "${briefs}/env.sh"; echo "$X_H|$X_BARE"`], {
    env: { ...process.env, X_H: 'user@host.example', X_BARE: '/srv/x.git' },
    encoding: 'utf8',
  }).trim()
  assert.equal(out, 'user@host.example|/srv/x.git')
})
