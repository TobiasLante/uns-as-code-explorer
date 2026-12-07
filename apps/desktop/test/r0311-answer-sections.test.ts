// 0.3.1 (QA review on fix/030-031-review 2a2a457, note): the answer's parts "Short answer" and "Facts" showed as bullet points. The prompt
// gives both sessions one frame of three numbered parts; they are the answer's headings. Written BEFORE the code; never edit it to make it pass.
//   H1 "1. Short answer", "2. Facts", "3. What cannot be answered" alone on a line: a heading with its number, no list
//   H2 any other numbered line is still a list item
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerHtml } from '../src/renderer/stage.ts';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

test('H1 the frame\'s three parts are headings', () => {
  const html = answerHtml('1. Short answer\nIt stopped.\n\n2. Facts\n| a | b |\n|---|---|\n| x | y |\n\n3. What cannot be answered\n- the cause', esc);
  assert.match(html, /<h4>1\. Short answer<\/h4><p>It stopped\.<\/p><h4>2\. Facts<\/h4><table>/);
  assert.match(html, /<h4>3\. What cannot be answered<\/h4><ul><li>the cause<\/li><\/ul>/);
  assert.doesNotMatch(html, /<li>Short answer|<li>Facts/);
});

test('H2 other numbered lines stay a list', () => {
  assert.equal(answerHtml('1. first step\n2. second step', esc), '<ul><li>first step</li><li>second step</li></ul>');
});
