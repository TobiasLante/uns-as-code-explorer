// QA sanity (rule hardcode, 04.12.2026, run 20261204T121159-explorer-feat_030-bef43d5): the recipe search's placeholder named a machine and an
// article of our demo plant ("e.g. sgm-004 or 14-1300") — at a customer that is someone else's example. The example comes from the data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processShellHtml } from '../src/renderer/process-views.ts';

const f = { text: '', cls: '', parked: false };
const row = (machine: string, article: string) => ({ recipeId: `r-${machine}`, machine, article, parked: false, bands: [] }) as never;

test('S1 the placeholder names a machine and an article of the recipes shown, never a fixed plant fact', () => {
  const h = processShellHtml([row('press-77', 'A-9'), row('press-78', 'A-10')], f);
  const ph = /placeholder="([^"]*)"/.exec(h)?.[1] ?? '';
  assert.match(ph, /press-77/); assert.match(ph, /A-9/);
  assert.doesNotMatch(h, /sgm-004|14-1300/);
});

test('S2 no recipes: a neutral placeholder without any id', () => {
  const ph = /placeholder="([^"]*)"/.exec(processShellHtml([], f))?.[1] ?? '';
  assert.equal(ph, 'machine or article');
});
