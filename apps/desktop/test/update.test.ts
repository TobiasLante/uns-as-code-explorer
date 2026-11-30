// 0.2.0 U1 oracle: newerThan / updateFrom (src/main/update.ts). The app asks GitHub's "latest release" once at start (unless the
// person switched it off); a release whose tag vX.Y.Z is newer than this version is offered with its page; anything else is nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newerThan, updateFrom, LATEST_API } from '../src/main/update.ts';

test('LATEST_API is the GitHub API of this repository', () => {
  assert.equal(LATEST_API, 'https://api.github.com/repos/TobiasLante/uns-as-code-explorer/releases/latest');
});

test('newerThan compares major, minor, patch as numbers', () => {
  assert.equal(newerThan('0.2.0', '0.1.4'), true);
  assert.equal(newerThan('0.1.10', '0.1.9'), true, 'numbers, not text');
  assert.equal(newerThan('1.0.0', '0.9.9'), true);
  assert.equal(newerThan('0.1.4', '0.1.4'), false);
  assert.equal(newerThan('0.1.3', '0.1.4'), false);
  assert.equal(newerThan('x', '0.1.4'), false, 'not a version');
});

test('updateFrom: a newer tag ⇒ { version, page }; same or older, a draft or a broken answer ⇒ undefined', () => {
  const page = 'https://github.com/TobiasLante/uns-as-code-explorer/releases/tag/v0.2.0';
  assert.deepEqual(updateFrom({ tag_name: 'v0.2.0', html_url: page }, '0.1.4'), { version: '0.2.0', page });
  assert.deepEqual(updateFrom({ tag_name: '0.2.1', html_url: page }, '0.1.4'), { version: '0.2.1', page }, 'a tag without v');
  assert.equal(updateFrom({ tag_name: 'v0.1.4', html_url: page }, '0.1.4'), undefined);
  assert.equal(updateFrom({ tag_name: 'v0.2.0', html_url: page, draft: true }, '0.1.4'), undefined);
  assert.equal(updateFrom({ tag_name: 'v0.2.0' }, '0.1.4'), undefined, 'no page');
  assert.equal(updateFrom({ tag_name: 'v0.2.0', html_url: 'https://evil.example/x' }, '0.1.4'), undefined, 'a page outside this repository is never offered');
  assert.equal(updateFrom(null, '0.1.4'), undefined);
  assert.equal(updateFrom('junk', '0.1.4'), undefined);
});

test('handlers.update(): asks once with the app version; switched off ⇒ no request at all; a failing request ⇒ nothing, no throw', async () => {
  const { createHandlers } = await import('../src/main/handlers.ts');
  const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const crypt = { available: async () => false, encrypt: async (p: string) => Buffer.from(p), decrypt: async (b: Buffer) => b.toString() };
  const page = 'https://github.com/TobiasLante/uns-as-code-explorer/releases/tag/v0.2.0';
  let calls = 0;
  const fake = (async () => { calls++; return new Response(JSON.stringify({ tag_name: 'v0.2.0', html_url: page }), { status: 200 }); }) as typeof fetch;
  const file = join(mkdtempSync(join(tmpdir(), 'ux-upd-')), 'settings.json');
  const h = createHandlers({ settingsFile: file, crypt, appVersion: '0.1.4', fetcher: fake });
  assert.deepEqual(await h.update(), { off: false, available: { version: '0.2.0', page } });
  assert.equal(calls, 1);
  await h.setUpdateCheck(false);
  assert.deepEqual(await h.update(), { off: true, available: undefined });
  assert.equal(calls, 1, 'switched off: GitHub is not asked');
  await h.setUpdateCheck(true);
  const broken = createHandlers({ settingsFile: file, crypt, appVersion: '0.1.4', fetcher: (async () => { throw new Error('offline'); }) as typeof fetch });
  assert.deepEqual(await broken.update(), { off: false, available: undefined });
});
