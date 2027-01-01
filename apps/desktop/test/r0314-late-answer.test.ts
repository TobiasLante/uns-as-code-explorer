// 0.3.14 (found on a picture for the README: the tree marked machine sgm-004, the detail showed "CNC-Fertigung"): a pick's late answer replaced
// the answer of the next pick. The page itself is walked by smoke/pick-race.ts (class, instance, Follow).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { samePick } from '../src/renderer/pick.ts';

test('a pick is the same until another one is made', () => {
  let picked = 'a';
  const same = samePick(() => picked);
  assert.equal(same(), true);
  picked = 'b'; assert.equal(same(), false);
  picked = 'a'; assert.equal(same(), true, 'picked again: its answer may be drawn');
});
test('every view that draws the answer for a pick asks whether it is still the pick', () => {
  const page = readFileSync(new URL('../src/renderer/renderer.ts', import.meta.url), 'utf8');
  for (const view of ['showEntity', 'showSource', 'showMxProfile', 'showPicked', 'refreshDetail']) {
    const start = page.indexOf(`async function ${view}(`), body = page.slice(start, page.indexOf('\n}\n', start));
    assert.ok(start >= 0 && body.includes('samePick('), view);
    assert.ok(body.indexOf('samePick(') < body.indexOf('await '), `${view}: the pick is kept before the first answer`);
  }
});
