// UX-P5A oracle: classify (packages/classify/src/classify.ts) — the rule chain of the brief, one violated condition per case,
// and every topic of both real hub recordings. // per-recording
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { classify } from '../src/index.ts';
import type { ClassifyInput } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const steady = [0, 1000, 2000, 3000, 4000, 5000];
const c = (i: Partial<ClassifyInput>) => classify({ times: [], ...i });

for (const dir of readdirSync(hubRoot).sort()) {
  test(`${dir}: telemetry subjects are telemetry, event and business subjects transactional, receipts unknown`, () => {
    const byTopic = new Map<string, { stream: string; data: string; times: number[] }>();
    for (const line of readFileSync(join(hubRoot, dir, 'recording.jsonl'), 'utf8').trim().split('\n')) {
      const r = JSON.parse(line) as { subject: string; stream: string; data: string; time: string };
      const t = byTopic.get(r.subject) ?? { stream: r.stream, data: r.data, times: [] };
      t.data = r.data; t.times.push(Date.parse(r.time)); byTopic.set(r.subject, t);
    }
    const seen = { telemetry: 0, transactional: 0, unknown: 0 };
    for (const [subject, t] of byTopic) {
      let value; try { value = JSON.parse(t.data); } catch { value = undefined; }
      const got = classify({ value, stream: t.stream, times: t.times.slice(-5) });
      const want = subject.includes('.telemetry.') ? 'telemetry'
        : subject.includes('.event.') || subject.startsWith('business.') ? 'transactional' : 'unknown';
      assert.equal(got.kind, want, subject);
      if (want !== 'unknown') assert.equal(got.certain, true, subject);
      seen[got.kind]++;
    }
    assert.ok(seen.transactional > 10 && seen.unknown >= 1, JSON.stringify(seen));
  });
}

test('rule 1 — payload field delivery', () => {
  assert.deepEqual(c({ value: { delivery: 'telemetry' } }), { kind: 'telemetry', certain: true, reason: 'payload delivery "telemetry"' });
  assert.deepEqual(c({ value: { delivery: 'transactional' } }), { kind: 'transactional', certain: true, reason: 'payload delivery "transactional"' });
  assert.deepEqual(c({ value: { delivery: 'event' } }), { kind: 'transactional', certain: true, reason: 'payload delivery "event"' });
  assert.deepEqual(c({ value: { delivery: 'telemetry' }, stream: 'BUSINESS' }).kind, 'telemetry', 'rule 1 before rule 2');
  assert.equal(c({ value: { delivery: 'other' } }).reason, 'no hint', 'another delivery value is no hint');
  assert.equal(c({ value: { delivery: 1 } }).reason, 'no hint', 'a non-string delivery is no hint');
  assert.equal(c({ value: [{ delivery: 'telemetry' }] }).reason, 'no hint', 'an array is not an object');
});

test('rule 2 — the JetStream stream', () => {
  assert.deepEqual(c({ stream: 'FACTORY_TELEMETRY' }), { kind: 'telemetry', certain: true, reason: 'stream FACTORY_TELEMETRY' });
  assert.deepEqual(c({ stream: 'plant_metrics' }), { kind: 'telemetry', certain: true, reason: 'stream plant_metrics' });
  assert.deepEqual(c({ stream: 'FACTORY_TRANSACTIONAL' }), { kind: 'transactional', certain: true, reason: 'stream FACTORY_TRANSACTIONAL' });
  assert.deepEqual(c({ stream: 'BUSINESS' }), { kind: 'transactional', certain: true, reason: 'stream BUSINESS' });
  assert.equal(c({ stream: 'Events' }).kind, 'transactional');
  assert.equal(c({ stream: 'orders_v2' }).kind, 'transactional');
  assert.equal(c({ stream: 'UNSAC_REPORTS' }).reason, 'no hint', 'a stream name without a hint');
  assert.equal(c({ stream: 'TELEMETRY_EVENTS' }).kind, 'telemetry', 'telemetry is tested first');
  assert.equal(c({ stream: 'X', value: { delivery: 'nope' } }).reason, 'no hint');
});

test('rule 3 — Kafka key, then compacted', () => {
  assert.deepEqual(c({ kafka: { key: true, compacted: false } }), { kind: 'transactional', certain: false, reason: 'Kafka messages carry a key' });
  assert.deepEqual(c({ kafka: { key: false, compacted: true } }), { kind: 'transactional', certain: false, reason: 'compacted topic' });
  assert.equal(c({ kafka: { key: true, compacted: true } }).reason, 'Kafka messages carry a key');
  assert.equal(c({ kafka: { key: false, compacted: false } }).reason, 'no hint');
  assert.equal(c({ kafka: { key: true, compacted: false }, stream: 'FACTORY_TELEMETRY' }).reason, 'stream FACTORY_TELEMETRY', 'rule 2 first');
});

test('rule 4 — the payload carries msgId, eventType or id (first found in that order)', () => {
  assert.deepEqual(c({ value: { id: 7 } }), { kind: 'transactional', certain: false, reason: 'payload carries "id"' });
  assert.equal(c({ value: { id: 'x', eventType: 'created' } }).reason, 'payload carries "eventType"');
  assert.equal(c({ value: { id: 'x', eventType: 'created', msgId: 'm' } }).reason, 'payload carries "msgId"');
  assert.equal(c({ value: { ids: 1, event: 2, msg: 3 } }).reason, 'no hint');
  assert.equal(c({ value: { id: 1 }, kafka: { key: false, compacted: true } }).reason, 'compacted topic', 'rule 3 first');
  assert.equal(c({ value: 'id' }).reason, 'no hint', 'a string payload carries no field');
});

test('rule 5 — MQTT retained, then QoS 1 or 2', () => {
  assert.deepEqual(c({ mqtt: { qos: 0, retained: true } }), { kind: 'transactional', certain: false, reason: 'retained message' });
  assert.deepEqual(c({ mqtt: { qos: 1, retained: false } }), { kind: 'transactional', certain: false, reason: 'QoS 1' });
  assert.deepEqual(c({ mqtt: { qos: 2, retained: false } }), { kind: 'transactional', certain: false, reason: 'QoS 2' });
  assert.equal(c({ mqtt: { qos: 2, retained: true } }).reason, 'retained message');
  assert.equal(c({ mqtt: { qos: 0, retained: false } }).reason, 'no hint');
  assert.equal(c({ mqtt: { qos: 1, retained: false }, value: { msgId: 'a' } }).reason, 'payload carries "msgId"', 'rule 4 first');
  assert.equal(c({ mqtt: { qos: 0, retained: false }, times: steady }).kind, 'telemetry', 'QoS 0 falls through to the rate');
});

test('rule 6 — the rate: at least 5 times, cv of the intervals < 0.5 steady, else sporadic', () => {
  assert.deepEqual(c({ times: steady }), { kind: 'telemetry', certain: false, reason: 'steady rate (cv 0.00)' });
  // intervals 1000, 1000, 1000, 2000 → mean 1250, population std 433.01 → cv 0.35
  assert.deepEqual(c({ times: [0, 1000, 2000, 3000, 5000] }), { kind: 'telemetry', certain: false, reason: 'steady rate (cv 0.35)' });
  // intervals 100, 100, 100, 3700 → mean 1000, std 1558.85 → cv 1.56
  assert.deepEqual(c({ times: [0, 100, 200, 300, 4000] }), { kind: 'transactional', certain: false, reason: 'sporadic (cv 1.56)' });
  // intervals 1, 3, 1, 3 → mean 2, std 1 → cv exactly 0.5 → sporadic
  assert.deepEqual(c({ times: [0, 1, 4, 5, 8] }), { kind: 'transactional', certain: false, reason: 'sporadic (cv 0.50)' });
  assert.equal(c({ times: [0, 1000, 2000, 3000] }).reason, 'no hint', '4 times are too few');
  assert.equal(c({ times: [5, 5, 5, 5, 5] }).reason, 'no hint', 'mean interval 0');
  assert.equal(c({ times: steady, mqtt: { qos: 0, retained: true } }).reason, 'retained message', 'rule 5 first');
});

test('rule 7 — no hint at all', () => {
  assert.deepEqual(c({}), { kind: 'unknown', certain: false, reason: 'no hint' });
  assert.deepEqual(c({ value: 93.3 }), { kind: 'unknown', certain: false, reason: 'no hint' });
  assert.deepEqual(c({ value: null }), { kind: 'unknown', certain: false, reason: 'no hint' });
});
