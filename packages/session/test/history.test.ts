// UX-P15A oracle: the session keeps, per topic, the bytes of the last message, the messages of the last 5 minutes (history) and
// the value before the last change (previous, changedAt) — for the topic detail panel and the changed-value marker in Topics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Message } from '@uns-explorer/core';
import type { Connector } from '@uns-explorer/connector-api';
import { decodeWith } from '@uns-explorer/decoder-api';
import { jsonDecoder } from '@uns-explorer/decoder-json';
import { createSession } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const enc = (s: string) => new TextEncoder().encode(s);
const msg = (topic: string, payload: string, receivedAt: number): Message => ({ topic, payload: enc(payload), receivedAt });
const fresh = (o: { historyMs?: number; historyMax?: number } = {}) => createSession({ connector: {} as Connector, decoders: [jsonDecoder], separator: '.', ...o });

test('payload: the bytes of the last message, for every topic of the hub recording', () => {
  const s = fresh();
  const last = new Map<string, Uint8Array>();
  for (const l of readFileSync(join(hubRoot, readdirSync(hubRoot).sort().at(-1)!, 'recording.jsonl'), 'utf8').trim().split('\n')) {
    const r = JSON.parse(l) as { subject: string; data: string; encoding: string; time: string };
    const payload = Buffer.from(r.data, r.encoding === 'base64' ? 'base64' : 'utf8');
    s.ingest({ topic: r.subject, payload, receivedAt: Date.parse(r.time) });
    last.set(r.subject, payload);
  }
  assert.ok(last.size > 100);
  for (const [topic, bytes] of last) assert.deepEqual(Buffer.from(s.topic(topic)!.payload), Buffer.from(bytes), topic);
  const probe = [...last.keys()].find((k) => k.includes('zz_probe'))!;
  assert.equal(s.topic(probe)!.last, undefined, 'a payload no decoder reads is still kept as bytes');
  assert.ok(s.topic(probe)!.payload.length > 0);
});

test('history: the last 5 minutes by the topic\'s newest receive time, in arrival order, with the decoded value', () => {
  const s = fresh();
  const t0 = 1_800_000_000_000;
  for (let i = 0; i <= 400; i++) s.ingest(msg('a.temp', `{"value":${i}}`, t0 + i * 1000));
  const h = s.topic('a.temp')!.history;
  const newest = t0 + 400_000;
  assert.equal(h.length, 301, 'receivedAt ≥ newest − 300 000: 100 s … 400 s');
  assert.equal(h[0]!.receivedAt, newest - 300_000);
  assert.deepEqual(h.at(-1), { receivedAt: newest, value: { value: 400 } });
  assert.deepEqual(h.map((x) => x.receivedAt), [...h.map((x) => x.receivedAt)].sort((a, b) => a - b));
  assert.equal(s.topic('a.temp')!.samples.length, 50, 'samples for classify and quality stay as before');
  s.ingest(msg('a.temp', 'not json', newest + 500));
  assert.deepEqual(s.topic('a.temp')!.history.at(-1), { receivedAt: newest + 500 }, 'a message that does not decode: no value');
  // a stored message read on connect may be older than the live ones: the window counts from the newest
  s.ingest(msg('b.x', '{"v":1}', t0 + 10_000));
  s.ingest(msg('b.x', '{"v":2}', t0 + 1_000_000));
  s.ingest(msg('b.x', '{"v":3}', t0 + 900_000));
  assert.deepEqual(s.topic('b.x')!.history.map((x) => x.receivedAt), [t0 + 1_000_000, t0 + 900_000], 'v1 is older than 5 min before v2');
  s.ingest(msg('b.x', '{"v":4}', t0 + 650_000));
  assert.deepEqual(s.topic('b.x')!.history.map((x) => x.receivedAt), [t0 + 1_000_000, t0 + 900_000], 'a late message older than newest − 5 min is not kept');
});

test('historyMs and historyMax: a shorter window; at most historyMax entries, the oldest go first', () => {
  const s = fresh({ historyMs: 10_000, historyMax: 5 });
  for (let i = 0; i < 20; i++) s.ingest(msg('c.y', `${i}`, 1000 * i));
  assert.deepEqual(s.topic('c.y')!.history.map((x) => x.value), [15, 16, 17, 18, 19], 'max 5');
  const w = fresh({ historyMs: 10_000 });
  for (let i = 0; i < 20; i++) w.ingest(msg('c.y', `${i}`, 1000 * i));
  assert.deepEqual(w.topic('c.y')!.history.map((x) => x.value), [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], 'receivedAt ≥ 19 000 − 10 000');
  const d = fresh();
  for (let i = 0; i < 3500; i++) d.ingest(msg('c.z', `${i}`, 1_000_000 + i));
  assert.equal(d.topic('c.z')!.history.length, 3000, 'default max 3000');
  assert.equal(d.topic('c.z')!.history[0]!.value, 500);
});

test('previous and changedAt: the value before the last change; the same value or an unreadable payload changes nothing', () => {
  const s = fresh();
  s.ingest(msg('m.v', '{"value":1}', 100));
  assert.equal(s.topic('m.v')!.previous, undefined, 'one value: no change yet');
  assert.equal(s.topic('m.v')!.changedAt, undefined);
  s.ingest(msg('m.v', '{"value":1}', 200));
  assert.equal(s.topic('m.v')!.changedAt, undefined, 'the same value again');
  s.ingest(msg('m.v', '{"value":2}', 300));
  assert.deepEqual([s.topic('m.v')!.previous, s.topic('m.v')!.changedAt], [{ value: 1 }, 300]);
  s.ingest(msg('m.v', '{"value":2}', 400));
  s.ingest(msg('m.v', 'garbage', 500));
  assert.deepEqual([s.topic('m.v')!.previous, s.topic('m.v')!.changedAt], [{ value: 1 }, 300], 'same value, then unreadable: unchanged');
  s.ingest(msg('m.v', '{"value":3}', 600));
  assert.deepEqual([s.topic('m.v')!.previous, s.topic('m.v')!.changedAt], [{ value: 2 }, 600], 'compared with the last OK value (2), not the garbage');
  s.ingest(msg('m.v', '{"value":3,"unit":"C"}', 700));
  assert.deepEqual([s.topic('m.v')!.previous, s.topic('m.v')!.changedAt], [{ value: 3 }, 700], 'any difference of the decoded value counts');
  // every other field stays as before
  assert.deepEqual(s.topic('m.v')!.last, decodeWith([jsonDecoder], msg('m.v', '{"value":3,"unit":"C"}', 700)));
  assert.deepEqual(s.topic('m.v')!.samples.map((x) => x.receivedAt), [100, 200, 300, 400, 500, 600, 700]);
});
