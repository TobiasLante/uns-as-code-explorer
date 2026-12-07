// 0.3.1 (QA review v0.3.0, #315): the header line ran over its edge in every screenshot ("2-hour key · wss://nats-demo.uns-as-code.com ·
// 173,384 topics · 223…") — the line keeps what a person needs at a glance; the counts of messages and index pointers move to the tooltip
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusText } from '../src/renderer/status-line.ts';

const st = { connected: true, url: 'wss://nats-demo.uns-as-code.com', topics: 173384, messages: 2234567, index: { pointers: 98765 } };
test('connected: key, broker host and topics on the line; everything in the tooltip', () => {
  const t = statusText(st, '2-hour key', 0);
  assert.equal(t.line, '2-hour key · nats-demo.uns-as-code.com · 173,384 topics');
  assert.equal(t.title, '2-hour key · wss://nats-demo.uns-as-code.com · 173,384 topics · 2,234,567 msgs · index 98,765 pointers');
});
test('the line stays short enough for the bar (at most 64 characters with the demo broker)', () => {
  assert.ok(statusText(st, '2-hour key', 0).line.length <= 64);
});
test('not connected and connecting keep their words', () => {
  assert.equal(statusText({ ...st, connected: false }, '', 0).line, 'not connected');
  assert.equal(statusText({ ...st, connected: false }, '', 5).line, 'connecting …');
});
