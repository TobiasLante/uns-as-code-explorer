// 0.3.0 (QA compare runs 27.11.2026: the demo hub grows by thousands of topics while Compare runs): new topics are put in their place in the
// sorted list on the next read, never all topics sorted anew. topics() must give what a fresh sort gives — after one new topic and many.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '../src/index.ts';

test('T1 topics() stays sorted while new topics come in batches of 1, 7, 300 and 3000', () => {
  const s = createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.' });
  const enc = new TextEncoder();
  let seed = 11;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed; };
  const all = new Set<string>();
  const put = () => { const t = `plant.line-${rnd() % 40}.m-${rnd() % 5000}`; all.add(t); s.ingest({ topic: t, payload: enc.encode('{"v":1}'), receivedAt: 1 }); };
  for (let i = 0; i < 2000; i++) put();
  for (const batch of [0, 1, 7, 300, 3000, 1]) {
    for (let i = 0; i < batch; i++) put();
    assert.deepEqual(s.topics().map((x) => x.topic), [...all].sort(), `after a batch of ${batch}`);
  }
});
