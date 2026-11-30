import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/index.ts';

test('@uns-explorer/decoder-json loads', () => {
  assert.equal(typeof mod, 'object');
});
