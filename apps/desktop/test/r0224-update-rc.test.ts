// 0.2.24 (owner 26.11.2026: the update check must see release candidates; it checks again by itself while the app runs): newerThan
// knows "x.y.z-rcN" — a candidate is older than its release and than every later version, candidates of one version count by N.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newerThan, updateFrom, UPDATE_EVERY_MS } from '../src/main/update.ts';

test('R1 a release is newer than its own candidates and than older versions run as candidates', () => {
  assert.equal(newerThan('0.2.24', '0.2.23-rc5'), true, 'the next version beats a candidate');
  assert.equal(newerThan('0.2.23', '0.2.23-rc5'), true, 'a release beats its own candidate');
  assert.equal(newerThan('0.2.23-rc5', '0.2.23'), false, 'a candidate never replaces its release');
  assert.equal(newerThan('0.2.23-rc6', '0.2.23-rc5'), true);
  assert.equal(newerThan('0.2.23-rc10', '0.2.23-rc9'), true, 'numbers, not text');
  assert.equal(newerThan('0.2.22', '0.2.23-rc5'), false);
  assert.equal(newerThan('0.2.23-rc5', '0.2.23-rc5'), false);
});
test('R2 updateFrom offers 0.2.24 to someone running 0.2.23-rc5', () => {
  const page = 'https://github.com/TobiasLante/uns-as-code-explorer/releases/tag/v0.2.24';
  assert.deepEqual(updateFrom({ tag_name: 'v0.2.24', html_url: page }, '0.2.23-rc5'), { version: '0.2.24', page });
});
test('R3 the app asks again while it runs: every 6 hours', () => {
  assert.equal(UPDATE_EVERY_MS, 6 * 3600 * 1000);
});
