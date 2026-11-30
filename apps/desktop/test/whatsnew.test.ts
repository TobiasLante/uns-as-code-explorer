// 0.2.0 N1 oracle: parseChangelog / whatsNewFor (src/renderer/whatsnew.ts). The changes of each version come from the CHANGELOG
// shipped with the app ("## <version> — …" then "- …" lines); the window opens when this version has lines and the person has not
// ticked "don't show again" for THIS version — a newer version shows its own changes once more (owner 27.10.).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChangelog, whatsNewFor } from '../src/renderer/whatsnew.ts';

const MD = `# Changelog

## 0.2.0 — beta (2026-10-28)
- A window shows what changed.
- One clean light design.

## 0.1.4 — beta (2026-10-27)
- The first start opens the public model.
  (a continued line)

## 0.1.3
`;

test('parseChangelog: each "## <version>" with its "- " lines; a continued line joins its item; a version without lines has []', () => {
  assert.deepEqual(parseChangelog(MD), {
    '0.2.0': ['A window shows what changed.', 'One clean light design.'],
    '0.1.4': ['The first start opens the public model. (a continued line)'],
    '0.1.3': [],
  });
  assert.deepEqual(parseChangelog(''), {});
});

test('whatsNewFor: lines of this version unless it was ticked for this version; a newer version shows again; no lines ⇒ nothing', () => {
  const ch = parseChangelog(MD);
  assert.deepEqual(whatsNewFor('0.2.0', undefined, ch), ['A window shows what changed.', 'One clean light design.'], 'first start of 0.2.0');
  assert.equal(whatsNewFor('0.2.0', '0.2.0', ch), undefined, 'ticked for 0.2.0');
  assert.deepEqual(whatsNewFor('0.2.0', '0.1.4', ch), ['A window shows what changed.', 'One clean light design.'], 'ticked for 0.1.4, now 0.2.0: shows again');
  assert.equal(whatsNewFor('0.1.3', undefined, ch), undefined, 'a version without lines');
  assert.equal(whatsNewFor('0.9.9', undefined, ch), undefined, 'a version not in the changelog');
});
