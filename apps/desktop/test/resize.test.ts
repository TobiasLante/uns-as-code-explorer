// owner 26.10.: the two-column areas get their width by mouse — widthAt gives the fixed column's width for a drag to x
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN, SPLITS, widthAt } from '../src/renderer/resize.ts';

const box = { left: 100, right: 1100 };
test('a drag sets the fixed column to the mouse: left from the left edge, right from the right edge (half the gap off)', () => {
  assert.equal(widthAt('left', 508, box, 16), 400);
  assert.equal(widthAt('right', 692, box, 16), 400);
});
test('both columns keep at least MIN, whatever the drag', () => {
  assert.equal(widthAt('left', 0, box, 16), MIN);
  assert.equal(widthAt('left', 5000, box, 16), 1000 - 16 - MIN);
  assert.equal(widthAt('right', 5000, box, 16), MIN);
  assert.equal(widthAt('right', 0, box, 16), 1000 - 16 - MIN);
});
test('every resizable area has its own width variable', () => {
  assert.equal(new Set(SPLITS.map((s) => s.key)).size, SPLITS.length);
});
