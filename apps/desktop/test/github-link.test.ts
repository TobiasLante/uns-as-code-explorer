// Finding 14 oracle (security audit 0.2.14): "Open on GitHub" of a property (handlers.ts property()) built its link from the model's
// file path as it was — "%2e%2e/%2e%2e/login/oauth/…" (or "..") in a path became another github.com page (OAuth phishing).
// githubBlobLink (src/main/url-policy.ts) encodes each path segment; read the way a browser reads it, the link stays on the blob of
// that commit — or there is no link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubBlobLink } from '../src/main/url-policy.ts';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const BASE = `/TobiasLante/osf-schemas/blob/${COMMIT}/`;

test('a plain path: the line of the file at that commit', () => {
  assert.equal(githubBlobLink('TobiasLante', 'osf-schemas', COMMIT, 'profiles/equipment/SMProfile-Machine.json', 12),
    `https://github.com/TobiasLante/osf-schemas/blob/${COMMIT}/profiles/equipment/SMProfile-Machine.json#L12`);
  assert.equal(githubBlobLink('TobiasLante', 'osf-schemas', COMMIT, 'profiles/a b/Ü.json'),
    `https://github.com/TobiasLante/osf-schemas/blob/${COMMIT}/profiles/a%20b/%C3%9C.json`);
});

test('no path from the model leads to another github.com page: dot segments, %2e%2e, ?, #, backslashes', () => {
  for (const path of [
    '../../../login/oauth/authorize?client_id=x&redirect_uri=https://evil.example',
    '%2e%2e/%2e%2e/%2e%2e/login/oauth/authorize', '%2E%2e/%2e%2E/x', '.%2e/.%2e/settings/tokens', 'profiles/../../../../settings',
    'profiles/./x', 'a?tab=repositories#readme', 'a\\..\\..\\settings', '//evil.example/x', '/abs/x', 'x/', '', '..', '.',
  ]) {
    const link = githubBlobLink('TobiasLante', 'osf-schemas', COMMIT, path, 3);
    if (link === undefined) continue;   // no link is fine
    const u = new URL(link);   // as the browser reads it
    assert.equal(u.origin, 'https://github.com', path);
    assert.ok(u.pathname.startsWith(BASE) && u.pathname.length > BASE.length, `${path} → ${u.pathname}`);
    assert.equal(u.search, '', `${path}: no query`);
    assert.ok(u.hash === '' || u.hash === '#L3', `${path}: ${u.hash}`);
  }
});

test('a line that is no positive whole number gives no fragment', () => {
  for (const line of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(githubBlobLink('o', 'r', COMMIT, 'a.json', line), `https://github.com/o/r/blob/${COMMIT}/a.json`, String(line));
  }
});
