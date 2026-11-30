// Desktop oracle 0.2.19 (opt-b3, 18.11.2026) — written BEFORE the code; never edit it to make it pass.
// Owner 18.11.2026: "hardcode ist VERBOTEN … SSOT ist next und die daten aus dem sim. ssot ist 6.3.0". The app named the plant "werk1" in
// its code (DEFAULT_MODEL.site). The plant comes from the model:
//   W1 DEFAULT_MODEL has no site (pinned in settings.test)
//   W2 useModel(source, tag, '') on a model with exactly ONE site → that site is used (status model.site) and saved
//   W3 useModel(source, tag, '') on a model with several sites → ok false, a message naming every site; nothing saved
//   W4 useModel(source, tag, 'nope') → ok false, a message naming the model's sites (a site the model lacks is never used)
import { test, before, after } from '../../../test/model-fixture.ts'; // skipped without the internal model fixture
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..', '..');
let dir = '';
let one = '', two = '';
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ux-site-'));
  one = join(dir, 'one'); two = join(dir, 'two');
  for (const d of [one, two]) { execFileSync('git', ['init', '-q', d]); execFileSync('git', ['-C', d, 'fetch', '-q', join(root, 'fixtures', 'model', 'osf-schemas-core630-66e00d7.bundle'), 'refs/heads/*:refs/heads/*']); execFileSync('git', ['-C', d, 'checkout', '-q', 'fixture-core630-66e00d7']); }
  // a second site in "two": a copy of the site folder under another name
  execFileSync('cp', ['-r', join(two, 'sites', 'werk1'), join(two, 'sites', 'plant-b')]);
  execFileSync('git', ['-C', two, 'add', '-A']);
  execFileSync('git', ['-C', two, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'second site']);
});
after(() => rmSync(dir, { recursive: true, force: true }));
// the app saves settings only with a keychain (the app passes Electron's safeStorage) — a fake one, as in settings.test
const crypt = { available: async () => true, encrypt: async (p: string) => Buffer.from('k1:' + p), decrypt: async (b: Buffer) => b.toString('utf8').slice(3) };
const branchOf = (d: string) => execFileSync('git', ['-C', d, 'rev-parse', '--abbrev-ref', 'HEAD']).toString().trim();

test('W2 one site in the model: used without naming it, and saved', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const file = join(dir, 's2.json');
  const h = createHandlers({ settingsFile: file, crypt });
  const r = await h.useModel(one, branchOf(one), '');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).model.site, 'werk1', 'the model\'s only site is saved');
});

test('W3 several sites and none named: refused, every site named, nothing saved', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const file = join(dir, 's3.json');
  const r = await createHandlers({ settingsFile: file, crypt }).useModel(two, branchOf(two), '');
  assert.equal(r.ok, false);
  assert.ok('message' in r && /plant-b/.test(r.message) && /werk1/.test(r.message), JSON.stringify(r));
  assert.ok(!existsSync(file) || JSON.parse(readFileSync(file, 'utf8')).model === undefined);
});

test('W4 a site the model lacks is never used', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const r = await createHandlers({ settingsFile: join(dir, 's4.json'), crypt }).useModel(one, branchOf(one), 'nope');
  assert.equal(r.ok, false);
  assert.ok('message' in r && /werk1/.test(r.message) && /nope/.test(r.message), JSON.stringify(r));
});
