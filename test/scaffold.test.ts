// P0 oracle: the monorepo matches docs/ARCHITECTURE.md (0.1 packages), each package is testable on its own,
// nothing imports apps/, the licence is Apache-2.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const PACKAGES_01 = [
  'core', 'connector-api', 'connector-mqtt', 'connector-nats', 'connector-kafka',
  'decoder-api', 'decoder-json', 'classify', 'quality', 'isa95-path',
  'model-git', 'model-match', 'records', 'relations', 'decisions', 'gaps', 'ontology',
];

test('LICENSE is Apache-2.0 and the root package says so', () => {
  assert.match(readFileSync(join(root, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(pkg.private, true);
  assert.deepEqual(pkg.workspaces, ['packages/*', 'apps/*']);
});

test('every 0.1 package of ARCHITECTURE.md exists with package.json, src/index.ts and a test', () => {
  for (const name of PACKAGES_01) {
    const dir = join(root, 'packages', name);
    assert.ok(existsSync(join(dir, 'package.json')), `${name}: package.json`);
    assert.ok(existsSync(join(dir, 'src', 'index.ts')), `${name}: src/index.ts`);
    const tests = existsSync(join(dir, 'test')) ? readdirSync(join(dir, 'test')).filter((f) => f.endsWith('.test.ts')) : [];
    assert.ok(tests.length > 0, `${name}: at least one test`);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    assert.equal(pkg.name, `@uns-explorer/${name}`);
    assert.equal(pkg.license, 'Apache-2.0');
    assert.ok(pkg.scripts?.test, `${name}: test script`);
  }
});

test('no package lists a package that is not in packages/ (and never apps/) as workspace dependency', () => {
  for (const name of PACKAGES_01) {
    const pkg = JSON.parse(readFileSync(join(root, 'packages', name, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pkg.dependencies ?? {}).filter((d) => d.startsWith('@uns-explorer/'))) {
      assert.ok(PACKAGES_01.includes(dep.slice('@uns-explorer/'.length)), `${name} → ${dep}`);
    }
  }
});

test('no connector API exposes publish (read only, 0.1)', () => {
  const api = readFileSync(join(root, 'packages', 'connector-api', 'src', 'index.ts'), 'utf8');
  assert.doesNotMatch(api, /\bpublish\s*[(:]/);
});
