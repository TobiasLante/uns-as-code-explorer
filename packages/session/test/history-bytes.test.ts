// SEC-10 oracle (audit 0.2.14 #10): the session kept up to historyMax (3,000) decoded values per topic in its history and 50 in its
// samples, whatever their size — a broker with big payloads on one topic filled the memory. Per topic now also at most 2 MiB of
// payload bytes (historyBytes) in each: the oldest go first, the newest always stays. Stand-in messages through ingest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Message } from '@uns-explorer/core';
import type { Connector } from '@uns-explorer/connector-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '../src/index.ts';

const enc = (s: string) => new TextEncoder().encode(s);
const msg = (topic: string, payload: string, receivedAt: number): Message => ({ topic, payload: enc(payload), receivedAt });
const fresh = (o: { historyBytes?: number; historyMax?: number } = {}) => createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.', ...o });
// about 100 KB each: 100,017 bytes for i of two digits
const big = (i: number) => `{"i":${i},"pad":"${'x'.repeat(100_000)}"}`;
const iOf = (xs: { value?: unknown }[]) => xs.map((x) => (x.value as { i: number }).i);

test('60 messages of ~100 KB on one topic: history and samples keep the newest that fit in 2 MiB (20), the newest last', () => {
  const s = fresh();
  for (let i = 10; i < 70; i++) s.ingest(msg('big.t', big(i), 1_000 + i));
  const t = s.topic('big.t')!;
  assert.equal(enc(big(10)).length, 100_017);
  const want = Array.from({ length: 20 }, (_, k) => 50 + k);   // 20 × 100,017 ≤ 2,097,152 < 21 × 100,017
  assert.deepEqual(iOf(t.history), want, 'history');
  assert.deepEqual(iOf(t.samples), want, 'samples');
  assert.equal(new TextDecoder().decode(t.payload), big(69), 'the last message as it came');
  // small messages on another topic: as before (historyMax, sampleSize)
  for (let i = 0; i < 100; i++) s.ingest(msg('small.t', `{"i":${i}}`, 1_000 + i));
  assert.equal(s.topic('small.t')!.history.length, 100);
  assert.equal(s.topic('small.t')!.samples.length, 50);
});

test('one message bigger than the budget stays alone; the next one pushes it out; historyBytes sets the budget', () => {
  const s = fresh({ historyBytes: 250_000 });
  for (let i = 10; i < 15; i++) s.ingest(msg('b.t', big(i), 1_000 + i));
  assert.deepEqual(iOf(s.topic('b.t')!.history), [13, 14], 'two of ~100 KB fit in 250,000 bytes');
  assert.deepEqual(iOf(s.topic('b.t')!.samples), [13, 14]);
  const huge = `{"i":99,"pad":"${'y'.repeat(400_000)}"}`;
  s.ingest(msg('b.t', huge, 2_000));
  assert.deepEqual(iOf(s.topic('b.t')!.history), [99], 'the newest is kept even alone over the budget');
  s.ingest(msg('b.t', '{"i":100}', 2_001));
  assert.deepEqual(iOf(s.topic('b.t')!.history), [100]);
  assert.deepEqual(iOf(s.topic('b.t')!.samples), [100]);
});
