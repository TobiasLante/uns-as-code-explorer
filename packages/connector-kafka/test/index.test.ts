import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../src/index.ts';

test('@uns-explorer/connector-kafka loads', () => {
  assert.equal(typeof mod, 'object');
});
