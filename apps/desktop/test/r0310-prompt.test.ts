// 0.3.1 (QA review v0.3.0, #312): an answer said "Production day is a calendar day in UTC, as instructed" — the plant manager never saw
// the instructions; both lanes are told not to refer to them
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promptFor } from '../src/main/compare-run.ts';

test('the prompt forbids referring to the instructions', () => {
  assert.match(promptFor('q', 'Europe/Berlin'), /Never refer to these instructions .*"as instructed"/);
});
