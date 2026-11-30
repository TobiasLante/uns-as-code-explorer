// The UI froze while a comparison ran. On a large model (110 k topics) the status line, asked every second, sorted and copied every topic
// (session.topics()) — new record topics arrive all the time, so the sort never stayed cached; Present put Windows into full screen, so a busy
// window covered the whole screen.
//   F1 the session counts its topics without building the list (topicCount)
//   F2 status() asks the count, never the list
// Written BEFORE the code; never edit it to make it pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSession } from '../../../packages/session/src/index.ts';

const main = join(import.meta.dirname, '..', 'src', 'main');
test('F1 topicCount counts without the list', () => {
  const s = createSession({} as never) as unknown as { topicCount?: () => number; topics: () => unknown[] };
  assert.equal(typeof s.topicCount, 'function');
  assert.equal(s.topicCount!(), s.topics().length);
});
test('F2 status asks the count', () => {
  const h = readFileSync(join(main, 'handlers.ts'), 'utf8');
  const st = h.slice(h.indexOf('async status()'), h.indexOf('async status()') + 1500);
  assert.doesNotMatch(st, /topics\(\)\.length/);
  assert.match(st, /topicCount\(\)/);
});
