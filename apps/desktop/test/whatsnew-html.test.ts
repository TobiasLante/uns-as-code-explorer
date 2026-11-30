// 0.2.12: what's new shows **bold** and `code` of the CHANGELOG as such, never raw stars — and stays escaped
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeHtml } from '../src/renderer/whatsnew.ts';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
test('bold and code are rendered, no raw stars', () => {
  assert.equal(changeHtml('**Android tablet app**: NATS `wss://`', esc), '<b>Android tablet app</b>: NATS <code>wss://</code>');
});
test('html in a changelog line stays text', () => {
  assert.equal(changeHtml('**<img src=x>**', esc), '<b>&lt;img src=x&gt;</b>');
});
