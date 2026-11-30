import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/index.ts';

test('@uns-explorer/ontology loads', () => {
  assert.equal(typeof mod, 'object');
});
