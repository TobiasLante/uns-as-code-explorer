// 0.3.1 (QA review on fix/030-031-review 2a2a457, breakdown, export side): the answer began with "Checking the ERP data for sgm-04: …"
// before "1. Short answer" — the text of an earlier message with no tool call after it stayed in front of the answer. Claude Code's result
// holds the final message's text. Written BEFORE the code; never edit it to make it pass.
//   A1 two text messages, the last one the answer: the lane's answer is the last one only
//   A2 the result is not the end of what was written (a result text of its own): the written text stays as it was
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLine, newLane } from '../src/main/compare-run.ts';

const ev = (event: unknown) => JSON.stringify({ type: 'stream_event', event });
const write = (t: string) => [ev({ type: 'message_start' }), ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })];
const result = (r: string) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, duration_ms: 10, result: r });

test('A1 the answer is the final message', () => {
  const answer = '1. Short answer\nThe machine stopped for a tool change.';
  let st = newLane('plain');
  for (const l of [...write('Checking the ERP data for sgm-04: the last confirmations.'), ...write(answer), result(answer)]) st = applyLine(st, l);
  assert.equal(st.status, 'done');
  assert.equal(st.text, answer);
});

test('A2 a result that is not the end of the text leaves the text', () => {
  let st = newLane('plain');
  for (const l of [...write('1. Short answer\nIt runs.'), result('done')]) st = applyLine(st, l);
  assert.equal(st.text, '1. Short answer\nIt runs.');
});
