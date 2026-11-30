// UX-P5C oracle: assess (packages/quality/src/assess.ts) — each measure with ≥ 2 inputs, its boundary and its "missing" case,
// and the topics of both real hub recordings. // per-recording
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assess } from '../src/index.ts';
import type { Sample } from '../src/index.ts';

const hubRoot = join(import.meta.dirname, '..', '..', '..', 'fixtures', 'hub');
const at = (...t: number[]): Sample[] => t.map((receivedAt) => ({ receivedAt, value: { v: 1 } }));

for (const dir of readdirSync(hubRoot).sort()) {
  test(`${dir}: telemetry topics are clean, their unit is the payload unit, the probe is not JSON`, () => {
    const byTopic = new Map<string, Sample[]>();
    const units = new Map<string, string>();
    for (const line of readFileSync(join(hubRoot, dir, 'recording.jsonl'), 'utf8').trim().split('\n')) {
      const r = JSON.parse(line) as { subject: string; data: string; time: string };
      let value; try { value = JSON.parse(r.data); } catch { value = undefined; }
      if (value && typeof value.unit === 'string') units.set(r.subject, value.unit);
      byTopic.set(r.subject, [...(byTopic.get(r.subject) ?? []), { receivedAt: Date.parse(r.time), value }]);
    }
    let telemetry = 0;
    for (const [subject, samples] of byTopic) {
      const q = assess(samples, samples.at(-1)!.receivedAt);
      assert.equal(q.messages, samples.length, subject);
      if (subject.includes('.zz_probe_')) assert.equal(q.notJson, 1, subject);
      if (!subject.includes('.telemetry.')) continue;
      telemetry++;
      assert.equal(q.notJson, 0, subject);
      assert.equal(q.timestampMissing, 0, subject);
      assert.equal(q.typeChanges, 0, subject);
      assert.equal(q.fieldSetChanges, 0, subject);
      assert.equal(q.unit, units.get(subject), subject);
      assert.equal(q.goodShare, 1, subject);
      assert.equal(q.stale, false, subject);
      assert.ok(q.latencyMs !== undefined, subject);
    }
    assert.ok(dir.endsWith('0634Z') || telemetry > 40, `${telemetry} telemetry topics`);
  });
}

test('median interval, stale and gaps', () => {
  assert.equal(assess([], 0).medianIntervalMs, undefined);
  assert.equal(assess(at(5), 9).medianIntervalMs, undefined);
  assert.equal(assess(at(0, 100, 300), 300).medianIntervalMs, 150, 'even count: mean of the two middles');
  assert.equal(assess(at(0, 100, 300, 400), 400).medianIntervalMs, 100, 'odd count: the middle');
  const s = at(0, 1000, 2000, 3000);
  assert.equal(assess(s, 6000).stale, false, 'exactly 3 × median is not stale');
  assert.equal(assess(s, 6001).stale, true);
  assert.equal(assess(at(0, 1000), 99999).stale, false, 'fewer than 3 samples');
  assert.equal(assess(at(5, 5, 5), 99999).stale, false, 'median 0');
  assert.equal(assess(at(0, 1000, 2000, 5000, 6000, 10001), 10001).gaps, 1, 'interval 3000 = 3 × median is no gap, 4001 is');
  assert.equal(assess(at(0, 1000, 2000, 6000, 7000, 12000), 12000).gaps, 2);
  assert.equal(assess(at(5, 5, 5, 9), 9).gaps, 0, 'median 0 → no gaps');
});

test('notJson and timestampMissing', () => {
  const q = assess([{ receivedAt: 1 }, { receivedAt: 2, value: 5 }, { receivedAt: 3, value: { a: 1 } }, { receivedAt: 4, value: { ts: 1 } }, { receivedAt: 5 }], 5);
  assert.equal(q.notJson, 2);
  assert.equal(q.timestampMissing, 1, 'only object samples count; the number 5 is not an object');
  assert.equal(assess([{ receivedAt: 1, value: { timestamp: 'garbage' } }], 1).timestampMissing, 1, 'an unparsable time is missing');
  assert.equal(assess([{ receivedAt: 1, value: [1] }], 1).timestampMissing, 0, 'an array is not an object');
});

test('payload time: timestamp, then ts, then time; ISO, epoch ms, epoch s — latency is the median', () => {
  const base = Date.parse('2026-10-22T11:00:00.000Z');
  const q = assess([
    { receivedAt: base + 100, value: { timestamp: '2026-10-22T11:00:00.000Z', ts: 0 } },
    { receivedAt: base + 1300, value: { ts: base + 1000 } },
    { receivedAt: base + 2500, value: { time: (base + 2000) / 1000 } },
  ], base + 2500);
  assert.equal(q.latencyMs, 300, 'latencies 100, 300, 500');
  assert.equal(q.timestampMissing, 0);
  assert.equal(assess(at(1, 2), 2).latencyMs, undefined);
  assert.equal(assess([{ receivedAt: base + 1000, value: { ts: base + 1500 } }, { receivedAt: base + 2000, value: { ts: base + 1500 } }], base + 2000).latencyMs, 0, 'negative and positive: median of -500 and 500');
  assert.equal(assess([{ receivedAt: base, value: { ts: (base - 250) / 1000 } }], base).latencyMs, 250, 'a number below 1e11 is epoch seconds');
});

test('outOfOrder counts a payload time that goes back between neighbours that both have one', () => {
  const v = (ts: number | undefined): Sample => ({ receivedAt: 1, value: ts === undefined ? { x: 1 } : { ts } });
  assert.equal(assess([v(1000), v(2000), v(1500), v(3000), v(2999)], 1).outOfOrder, 2);
  assert.equal(assess([v(2000), v(undefined), v(1000)], 1).outOfOrder, 0, 'a sample without time breaks the pair');
  assert.equal(assess([v(1000), v(1000)], 1).outOfOrder, 0, 'equal is not back');
});

test('typeChanges: the type of value.value when the object has one, else of the value', () => {
  const s = (...v: unknown[]) => v.map((value, i) => ({ receivedAt: i, value: value as Sample['value'] }));
  assert.equal(assess(s({ value: 1 }, { value: 2 }, { value: '3' }, { value: 4 }), 9).typeChanges, 2);
  assert.equal(assess(s(1, 'a', null, [1], { a: 1 }), 9).typeChanges, 4, 'number, string, null, array, object');
  assert.equal(assess(s({ value: null }, { value: null }), 9).typeChanges, 0);
  assert.equal(assess([{ receivedAt: 1, value: 1 }, { receivedAt: 2 }, { receivedAt: 3, value: 'x' }], 9).typeChanges, 0, 'an undecoded sample breaks the pair');
  assert.equal(assess(s({ value: 1 }, { other: 1 }), 9).typeChanges, 1, 'number vs object');
});

test('fieldSetChanges: consecutive objects with a different set of keys (order does not matter)', () => {
  const s = (...v: object[]) => v.map((value, i) => ({ receivedAt: i, value: value as Sample['value'] }));
  assert.equal(assess(s({ a: 1, b: 2 }, { b: 3, a: 4 }, { a: 1 }, { a: 1, c: 1 }), 9).fieldSetChanges, 2);
  assert.equal(assess(s({ a: 1 }, [1, 2], { b: 1 }), 9).fieldSetChanges, 0, 'an array breaks the pair');
});

test('unit is the last string unit; goodShare over samples with a string quality', () => {
  const s = (...v: object[]) => v.map((value, i) => ({ receivedAt: i, value: value as Sample['value'] }));
  const q = assess(s({ unit: 'CEL', quality: 'Good' }, { unit: 'KWT', quality: 'BAD' }, { quality: 'good' }, { unit: 5 }, { q: 1 }), 9);
  assert.equal(q.unit, 'KWT');
  assert.equal(q.goodShare, 2 / 3);
  const none = assess(s({ a: 1 }), 9);
  assert.equal(none.unit, undefined);
  assert.equal(none.goodShare, undefined);
  assert.equal(assess([], 0).messages, 0);
});
