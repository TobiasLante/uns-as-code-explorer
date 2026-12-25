// QA issue "long-function": initStage was one 290-line function holding every task of the Compare page. It is split by task into
// functions of their own; this keeps any function of the stage page readable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'stage.ts'), 'utf8').split('\n');
const MAX_LINES = 100;

test('no top-level function of the stage page is longer than ' + MAX_LINES + ' lines', () => {
  const tooLong: string[] = [];
  for (let i = 0; i < src.length; i++) {
    if (!/^(export )?(async )?function \w+/.test(src[i]!)) continue;
    let j = i;
    // a top-level function ends at the first closing brace in column 0 (a one-line function ends on its own line)
    if (!/\}\s*$/.test(src[i]!) || src[i]!.endsWith('{')) { while (j < src.length && src[j] !== '}') j++; }
    const len = j - i + 1;
    if (len > MAX_LINES) tooLong.push(`${src[i]!.slice(0, 60)} … ${len} lines`);
  }
  assert.deepEqual(tooLong, []);
});
