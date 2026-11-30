// 0.2.0 V1 oracle (owner 27.10.2026: "was ist, wenn wir im Git einen Breaking Change haben?"): versionsOf / compatOf
// (packages/model-git/src/compat.ts). The Explorer names the model versions it reads (major of core, grammar, UNS convention);
// a model with a NEWER major is not read silently: compatOf says so in one line per part, and ok is false.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionsOf, compatOf, READS, OLDEST } from '../src/index.ts';

test('versionsOf: standard.json version + grammar, uns-convention version; a missing or non-string field is absent', () => {
  assert.deepEqual(versionsOf({ version: '4.2.0', grammar: '4.0.0' }, { version: '1.2.0' }), { core: '4.2.0', grammar: '4.0.0', convention: '1.2.0' });
  assert.deepEqual(versionsOf({ version: '6.0.0' }, undefined), { core: '6.0.0' });
  assert.deepEqual(versionsOf(undefined, { version: 3 }), {});
});

// 0.2.8 UX-C6 (owner 29.10.2026: core600 "wird das neue next"): standard 7.0.0, grammar 4.12.0, UNS convention 2.0.0
// V1 (feat/mcp, opt-b3, 17.11.2026; owner 17.11. "dann lass den explorer nachziehen"): core 6.3.0 = standard 7.3.0, grammar 4.13.0,
// UNS convention 4.0.0 (element subjects). The convention forms 2.x and 3.x are still read (their subjects resolve as previous forms).
test('READS: the majors this Explorer reads (core630: standard 7.3.0, grammar 4.13.0, convention 4.0.0); OLDEST: read without a line from', () => {
  assert.deepEqual(READS, { core: 7, grammar: 4, convention: 4 });
  assert.deepEqual(OLDEST, { core: 7, grammar: 4, convention: 2 });
});

test('compatOf: the same majors (any minor/patch) ⇒ ok, no line', () => {
  assert.deepEqual(compatOf({ core: '7.0.0', grammar: '4.12.0', convention: '2.0.0' }), { ok: true, lines: [] });
  assert.deepEqual(compatOf({ core: '7.9.3', grammar: '4.0.0', convention: '2.1.0' }), { ok: true, lines: [] });
});

test('compatOf: a newer major ⇒ not ok, one line per part naming both versions, in the order core, grammar, convention', () => {
  assert.deepEqual(compatOf({ core: '8.0.0', grammar: '5.1.0', convention: '2.0.0' }), {
    ok: false,
    lines: ['the model uses core 8.0.0; this Explorer reads core 7.x', 'the model uses grammar 5.1.0; this Explorer reads grammar 4.x'],
  });
  assert.deepEqual(compatOf({ core: '7.0.0', grammar: '4.12.0', convention: '5.0.0' }), { ok: false, lines: ['the model uses UNS convention 5.0.0; this Explorer reads UNS convention 4.x'] });
  // V1: 2.x (core600), 3.x (core 6.2.0 next-620-draft) and 4.x (core630) are all read without a line
  for (const c of ['2.0.0', '3.0.0', '4.0.0']) assert.deepEqual(compatOf({ core: '7.3.0', grammar: '4.13.0', convention: c }), { ok: true, lines: [] }, c);
});

test('compatOf: an older major is read (ok) but said; a missing or unreadable version is said, never fails', () => {
  // the public next of 27.10.2026 (standard 4.2.0, convention 1.2.0): read, and said that it is older
  assert.deepEqual(compatOf({ core: '4.2.0', grammar: '4.0.0', convention: '1.2.0' }), { ok: true, lines: ['the model uses core 4.2.0, older than this Explorer reads (7.x): some parts may not show', 'the model uses UNS convention 1.2.0, older than this Explorer reads (2.x): some parts may not show'] });
  assert.deepEqual(compatOf({}), { ok: true, lines: ['the model names no core version', 'the model names no grammar version', 'the model names no UNS convention version'] });
  assert.deepEqual(compatOf({ core: 'next', grammar: '4.0.0', convention: '2.0.0' }), { ok: true, lines: ['the model names core "next", not a version'] });
});

test('compatOf takes the majors to compare with as a second argument (the next Explorer reads more)', () => {
  assert.deepEqual(compatOf({ core: '6.0.0', grammar: '5.0.0', convention: '1.2.0' }, { core: 6, grammar: 5, convention: 1 }), { ok: true, lines: [] });
});
